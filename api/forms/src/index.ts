import { Hono, type Context } from "hono";
import { EMAIL_FROM } from "../../src/origins";

type EmailJob = { id: string };
type Bindings = {
  REQUESTS_DB: D1Database;
  EMAIL_QUEUE: Queue<EmailJob>;
  FORM_RATE_LIMITER: RateLimit;
  TURNSTILE_SECRET_KEY: string;
  // Each Worker needs its own secret binding, even when both use the same Resend account.
  RESEND_API_KEY?: string;
};

const app = new Hono<{ Bindings: Bindings }>();
const PROJECT = "trasformazioni-in-movimento";
const FORM_PATH = `/api/forms/${PROJECT}`;
const PAGE_PATH = `/${PROJECT}/`;
const THANK_YOU_PATH = `/${PROJECT}/grazie/`;
const SITE_ORIGIN = "https://projects.associazionesportivaama.org";
const LOCAL_ORIGIN_PATTERN = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/;
const CITIES = ["Solo online, per ora", "Modena", "Bologna", "Milano", "Varese"];
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const NOTICE_VERSION = "2026-12-28";
const MAX_BODY_BYTES = 4096;
const OFFICE_EMAIL = "amministrazione.ama.asd@gmail.com";
const EMAIL_SUBJECT = "Completa il tesseramento · Trasformazioni in Movimento";

function emailText(name: string): string {
  return `Ciao ${name},
grazie per aver scelto Trasformazioni in Movimento.

Per partecipare dobbiamo creare il tuo profilo collegato alla tua tessera A.M.A., compila il form e procedi con il pagamento della quota di 25 € valida per 12 mesi:
(Ti bastano due minuti)
https://forms.gle/PD3XP2pLDn9Mpw418

Quando abbiamo verificato il pagamento, ti mandiamo il numero di tessera e i link alla rubrica Trasformazioni in Movimento. Di solito ci vogliono pochi giorni lavorativi.

Con la tessera A.M.A. hai:
• tutti gli appuntamenti online del cerchio
• la playlist con i cerchi passati, da rivedere quando vuoi
• il prezzo scontato per gli eventi dal vivo di marzo e settembre

Il primo appuntamento di «Mente libera» è giovedì 28 gennaio: 7 passi verso una mente più libera, con Riccardo Perandin e altri professionisti A.M.A.

Hai una domanda? Rispondi pure a questa email.
A presto nel cerchio,
Il team di A.M.A.
ASD Acqua in Movimento Academy APS`;
}

type RequestRow = {
  id: string;
  email: string;
  name: string;
  city: string | null;
  status: "pending" | "sent" | "needs_review";
  accepted_at: string;
};

function siteOrigin(c: Context): string {
  const origin = c.req.header("origin");
  const localApi = ["127.0.0.1", "localhost"].includes(new URL(c.req.url).hostname);
  return localApi && origin && LOCAL_ORIGIN_PATTERN.test(origin) ? origin : SITE_ORIGIN;
}

function field(body: Record<string, unknown>, key: string): string | null {
  const value = body[key];
  return typeof value === "string" ? value.trim() : null;
}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Error && /UNIQUE constraint failed: form_requests\.project, form_requests\.email/.test(error.message);
}

async function readSmallBody(request: Request): Promise<string | null> {
  if (!request.body) return "";
  const reader = request.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel();
      return null;
    }
    parts.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) { bytes.set(part, offset); offset += part.byteLength; }
  return new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes);
}

async function verifyTurnstile(token: string, secret: string, expectedHost: string): Promise<boolean> {
  if (!secret || !token || token.length > 2048) return false;
  const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ secret, response: token }),
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error("Turnstile unavailable");
  const result = await response.json() as { success?: boolean; hostname?: string; action?: string };
  return result.success === true && result.hostname === expectedHost && result.action === PROJECT;
}

app.get("/api/health", (c) => c.json({ ok: true }));

app.post(FORM_PATH, async (c) => {
  const target = (path: string) => new URL(path, siteOrigin(c)).toString();
  const back = (code: string) => c.redirect(target(`${PAGE_PATH}?esito=${code}#iscrizione`), 303);
  // Cloudflare sets this header for routed requests; never trust X-Forwarded-For.
  const ip = c.req.header("cf-connecting-ip") ??
    (["localhost", "127.0.0.1"].includes(new URL(c.req.url).hostname) ? "local-dev" : null);
  if (!ip) return back("temporaneo");
  try {
    if (!(await c.env.FORM_RATE_LIMITER.limit({ key: `${PROJECT}:${ip}` })).success) return back("limite");
  } catch {
    return back("temporaneo");
  }
  const contentType = c.req.header("content-type") ?? "";
  if (!/^application\/x-www-form-urlencoded(?:\s*;|$)/i.test(contentType)) return back("campi");
  if (Number(c.req.header("content-length")) > MAX_BODY_BYTES) return back("campi");

  let body: Record<string, unknown>;
  try {
    const raw = await readSmallBody(c.req.raw);
    if (raw === null) return back("campi");
    const params = new URLSearchParams(raw);
    const allowed = ["nome", "email", "citta", "privacy", "novita", "cf-turnstile-response"];
    if ([...params.keys()].some((key) => !allowed.includes(key) || params.getAll(key).length !== 1)) return back("campi");
    body = Object.fromEntries(params);
  } catch {
    return back("campi");
  }

  const name = field(body, "nome")?.replace(/\s+/g, " ");
  const email = field(body, "email")?.toLowerCase();
  const city = field(body, "citta");
  const privacy = field(body, "privacy");
  const news = field(body, "novita");
  const token = field(body, "cf-turnstile-response");
  if (!name || name.length > 100 || /[\u0000-\u001f\u007f]/.test(name) || !email || email.length > 254 || !EMAIL_PATTERN.test(email)
    || (city !== null && city !== "" && !CITIES.includes(city))
    || privacy !== "on" || (news !== null && news !== "on")) return back("campi");

  try {
    const requestHost = new URL(c.req.url).hostname;
    const host = ["localhost", "127.0.0.1"].includes(requestHost)
      ? new URL(siteOrigin(c)).hostname : new URL(SITE_ORIGIN).hostname;
    if (!await verifyTurnstile(token ?? "", c.env.TURNSTILE_SECRET_KEY, host)) return back("verifica");
  } catch {
    return back("temporaneo");
  }

  const id = crypto.randomUUID();
  try {
    await c.env.REQUESTS_DB.prepare(
      "INSERT INTO form_requests (id, project, email, name, city, news_opt_in, notice_version) VALUES (?, ?, ?, ?, ?, ?, ?)",
    ).bind(id, PROJECT, email, name, city || null, news === "on" ? 1 : 0, NOTICE_VERSION).run();
  } catch (error) {
    if (isUniqueViolation(error)) return back("gia-richiesto");
    console.error("Request storage failed", error instanceof Error ? error.name : "unknown");
    return back("temporaneo");
  }

  try {
    await c.env.EMAIL_QUEUE.send({ id });
    await c.env.REQUESTS_DB.prepare("UPDATE form_requests SET last_enqueued_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'pending'").bind(id).run();
  } catch {
    // The durable pending record is recovered by the scheduled handler.
    console.error("Request accepted but queue publication failed", id);
    return back("temporaneo");
  }
  return c.redirect(target(THANK_YOU_PATH), 303);
});

// The database record is the outbox. Re-publishing is safe: the consumer and
// Resend both use the stable request ID for de-duplication.
async function reconcile(env: Bindings): Promise<void> {
  const pending = await env.REQUESTS_DB.prepare(
    "SELECT id FROM form_requests WHERE status = 'pending' AND last_enqueued_at IS NULL AND accepted_at < datetime('now', '-5 minutes') LIMIT 50",
  ).all<{ id: string }>();
  for (const row of pending.results) {
    await env.EMAIL_QUEUE.send({ id: row.id });
    await env.REQUESTS_DB.prepare("UPDATE form_requests SET last_enqueued_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'pending'").bind(row.id).run();
  }
}

async function deliver(id: string, env: Bindings): Promise<void> {
  const row = await env.REQUESTS_DB.prepare(
    "SELECT id, email, name, city, status, accepted_at FROM form_requests WHERE id = ?",
  ).bind(id).first<RequestRow>();
  if (!row || row.status !== "pending") return;

  // A missing API key cannot deliver mail: keep the request for office review.
  if (!env.RESEND_API_KEY) {
    await env.REQUESTS_DB.prepare("UPDATE form_requests SET status = 'needs_review' WHERE id = ? AND status = 'pending'").bind(id).run();
    console.error("Resend API key missing", id);
    return;
  }
  // Resend's key only lasts 24 hours. Never retry an ambiguous send after that.
  if (Date.now() - Date.parse(`${row.accepted_at.replace(" ", "T")}Z`) > 23 * 60 * 60 * 1000) {
    await env.REQUESTS_DB.prepare("UPDATE form_requests SET status = 'needs_review' WHERE id = ? AND status = 'pending'").bind(id).run();
    console.error("Email requires manual review", id);
    return;
  }
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      authorization: `Bearer ${env.RESEND_API_KEY}`,
      "content-type": "application/json",
      "Idempotency-Key": `project-form/${id}`,
    },
    body: JSON.stringify({
      from: EMAIL_FROM,
      to: [row.email],
      cc: [OFFICE_EMAIL],
      reply_to: OFFICE_EMAIL,
      subject: EMAIL_SUBJECT,
      text: emailText(row.name),
    }),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) {
    // Bad payload/credentials cannot be fixed by queue retries. Provider 429,
    // 5xx, and concurrent-idempotency conflicts may recover on a later attempt.
    if (response.status !== 429 && response.status < 500 && response.status !== 409) {
      await env.REQUESTS_DB.prepare("UPDATE form_requests SET status = 'needs_review' WHERE id = ? AND status = 'pending'").bind(id).run();
      console.error("Permanent email provider failure", id, response.status);
      return;
    }
    throw new Error(`Temporary email provider failure: ${response.status}`);
  }
  const result = await response.json() as { id?: string };
  if (!result.id) throw new Error("Email provider returned no ID");
  await env.REQUESTS_DB.prepare(
    "UPDATE form_requests SET status = 'sent', provider_id = ?, sent_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'pending'",
  ).bind(result.id, id).run();
}

export default {
  fetch: (request: Request, env: Bindings, ctx: ExecutionContext) => app.fetch(request, env, ctx),
  async queue(batch: MessageBatch<EmailJob>, env: Bindings) {
    for (const message of batch.messages) {
      try {
        if (batch.queue === "projects-form-email-dead") {
          await env.REQUESTS_DB.prepare("UPDATE form_requests SET status = 'needs_review' WHERE id = ? AND status = 'pending'").bind(message.body.id).run();
          console.error("Email moved to manual review", message.body.id);
        } else {
          await deliver(message.body.id, env);
        }
        message.ack();
      } catch (error) {
        console.error("Email attempt failed", message.body.id, error instanceof Error ? error.name : "unknown");
        message.retry();
      }
    }
  },
  async scheduled(_event: ScheduledEvent, env: Bindings) {
    await reconcile(env);
  },
};
