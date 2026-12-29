import { Hono, type Context } from "hono";
import { EMAIL_FROM } from "../../src/origins";
import { isLocalRuntime, localEmailEndpoint, TURNSTILE_TEST_SECRET, type LocalBindings } from "../../src/local";

type EmailJob = { id: string };
type Bindings = LocalBindings & {
  DB: D1Database;
  EMAIL_QUEUE: Queue<EmailJob>;
  FORM_RATE_LIMITER: RateLimit;
  TURNSTILE_SECRET_KEY: string;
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
const EMAIL_SUBJECT = "Trasformazioni in Movimento: completa la tua iscrizione";
const FORM_URL = "https://forms.gle/PD3XP2pLDn9Mpw418";
const PRIVACY_URL = `${SITE_ORIGIN}/${PROJECT}/privacy/`;

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function emailText(name: string): string {
  return `Ciao ${name},
grazie per aver scelto Trasformazioni in Movimento.

Per partecipare dobbiamo creare il tuo profilo collegato alla tua tessera A.M.A., compila il form e procedi con il pagamento della quota di 25 € valida per 12 mesi:
(Ti bastano due minuti)
${FORM_URL}

Quando abbiamo verificato il pagamento, ti mandiamo il numero di tessera e i link alla rubrica Trasformazioni in Movimento. Di solito ci vogliono pochi giorni lavorativi.

Con la tessera A.M.A. hai:
• tutti gli appuntamenti online del cerchio
• la playlist con i cerchi passati, da rivedere quando vuoi
• il prezzo scontato per gli eventi dal vivo di marzo e settembre

Hai una domanda? Rispondi pure a questa email.
A presto nel cerchio,
Il team di A.M.A.
ASD Acqua in Movimento Academy APS`;
}

/**
 * HTML confirmation email. Table layout and inline styles keep it readable in
 * email clients; the logos are absolute PNG URLs served by the project site.
 */
function emailHtml(name: string): string {
  const escapedName = escapeHtml(name);
  const headingFont = "'Baloo 2','Trebuchet MS',Arial,sans-serif";
  const tableAttrs = 'role="presentation" cellpadding="0" cellspacing="0" border="0"';
  const logoUrl = (file: string) => `${SITE_ORIGIN}/assets/${file}`;
  const footerLinkStyle = "color:#e8c37a;font-weight:600;text-decoration:underline";
  const bullets = [
    "tutti gli appuntamenti online del cerchio",
    "la playlist con i cerchi passati, da rivedere quando vuoi",
    "il prezzo scontato per gli eventi dal vivo di marzo e settembre",
  ];

  return [
    '<!doctype html>',
    '<html lang="it">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta name="x-apple-disable-message-reformatting">',
    '<meta name="color-scheme" content="light only">',
    `<title>${EMAIL_SUBJECT}</title>`,
    '<style>',
    "@import url('https://fonts.googleapis.com/css2?family=Baloo+2:wght@700;800&family=Poppins:wght@400;500;600&display=swap');",
    '@media only screen and (max-width:600px){.px{padding-left:18px!important;padding-right:18px!important}.card{padding:18px!important}.h1{font-size:30px!important}.price{font-size:32px!important}}',
    '</style>',
    '</head>',
    '<body bgcolor="#e9e4d8" style="margin:0;padding:0;background:#e9e4d8">',
    '<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all">Compila il form e paga la quota: ti bastano due minuti.</div>',
    `<table ${tableAttrs} width="100%" bgcolor="#e9e4d8" style="border-collapse:collapse;background:#e9e4d8;font-family:'Poppins','Helvetica Neue',Arial,sans-serif;color:#1c373a">`,
    '<tr><td align="center" style="padding:32px 16px">',
    `<table ${tableAttrs} width="600" style="width:100%;max-width:600px;border-collapse:collapse;background:#f6f1e8;border-radius:20px">`,
    '<tr><td class="px" style="padding:12px 32px 0;font-size:12px;line-height:1.5;color:#6b7f7e;text-align:center">Compila il form e paga la quota: ti bastano due minuti.</td></tr>',
    '<tr><td class="px" bgcolor="#1c373a" style="background:#1c373a;padding:28px 32px 36px;color:#f3efe6;border-radius:20px 20px 0 0">',
    `<table ${tableAttrs}><tr>`,
    `<td style="padding-right:12px"><img src="${logoUrl("email-logo-trasformazioni.png")}" width="56" height="56" alt="Trasformazioni in Movimento" style="display:block;border:0"></td>`,
    `<td style="font-family:${headingFont};font-weight:700;font-size:18px;line-height:1.05;color:#f3efe6">Trasformazioni<br><span style="color:#e8c37a">in Movimento</span></td>`,
    '</tr></table>',
    `<p style="margin:28px 0 0;font-size:16px;line-height:1.5;color:#d5dedc">Ciao ${escapedName},</p>`,
    `<h1 class="h1" style="margin:6px 0 0;font-family:${headingFont};font-weight:800;font-size:40px;line-height:1.05;color:#f3efe6">Ci siamo quasi. <br><span style="color:#e8c37a">Manca solo la tua tessera.</span></h1>`,
    '<p style="margin:14px 0 0;font-size:16px;line-height:1.55;color:#d5dedc">Grazie per aver scelto Trasformazioni in Movimento.</p>',
    '</td></tr>',
    '<tr><td class="px" style="padding:28px 32px 8px">',
    `<table ${tableAttrs} width="100%"><tr><td class="card" bgcolor="#e8c37a" style="background:#e8c37a;border-radius:18px;padding:24px;color:#1c373a">`,
    '<p style="margin:0;font-size:15px;line-height:1.55">Per partecipare dobbiamo creare il tuo profilo collegato alla tua tessera A.M.A.: compila il form e procedi con il pagamento della quota.</p>',
    `<p style="margin:12px 0 0;font-size:15px;line-height:1.5"><b class="price" style="font-family:${headingFont};font-weight:800;font-size:40px;line-height:1.05">25 €</b>&nbsp; valida per 12 mesi</p>`,
    '<p style="margin:6px 0 18px;font-size:14px;line-height:1.5">Ti bastano due minuti.</p>',
    `<table ${tableAttrs} width="100%" style="border-collapse:separate"><tr><td align="center" bgcolor="#c4502e" style="background:#c4502e;border-radius:999px;padding:16px 24px;font-weight:600;font-size:17px;line-height:1.3"><a href="${FORM_URL}" style="display:inline-block;color:#ffffff;text-decoration:none;font-weight:600;font-size:17px;line-height:1.3">Compila il form e paga</a></td></tr></table>`,
    '</td></tr></table>',
    '</td></tr>',
    '<tr><td class="px" style="padding:22px 32px 0;font-size:15px;line-height:1.55">Quando abbiamo verificato il pagamento, ti mandiamo il numero di tessera e i link alla rubrica Trasformazioni in Movimento. Di solito ci vogliono pochi giorni lavorativi.</td></tr>',
    '<tr><td class="px" style="padding:22px 32px 0">',
    `<p style="margin:0;font-family:${headingFont};font-weight:800;font-size:24px;line-height:1.05">Con la tessera A.M.A. hai</p>`,
    `<table ${tableAttrs} width="100%" style="margin-top:8px">`,
    ...bullets.map((item) => `<tr><td width="22" valign="top" style="padding:5px 0;color:#c4502e;font-size:18px;line-height:1.3">•</td><td style="padding:5px 0;font-size:15px;line-height:1.5">${item}</td></tr>`),
    '</table>',
    '</td></tr>',
    '<tr><td class="px" style="padding:22px 32px 28px;font-size:15px;line-height:1.55">Hai una domanda? Rispondi pure a questa email.<br><br>A presto nel cerchio,<br><b>Il team di A.M.A.</b><br><span style="font-size:13px;color:#6b7f7e">ASD Acqua in Movimento Academy APS</span></td></tr>',
    '<tr><td class="px" bgcolor="#1c373a" style="background:#1c373a;padding:24px 32px;text-align:center;color:#d5dedc;font-size:12px;line-height:1.6;border-radius:0 0 20px 20px">',
    `<table ${tableAttrs} align="center" style="margin:0 auto 14px"><tr>`,
    `<td style="padding:0 10px"><img src="${logoUrl("email-logo-trasformazioni.png")}" width="44" height="44" alt="Trasformazioni in Movimento" style="display:block;border:0"></td>`,
    `<td style="padding:0 10px"><img src="${logoUrl("email-logo-ama-bianco.png")}" width="70" height="70" alt="A.M.A. – Acqua in Movimento Academy" style="display:block;border:0"></td>`,
    `<td style="padding:0 10px"><img src="${logoUrl("email-logo-csen.png")}" width="44" height="44" alt="Affiliata CSEN – Centro Sportivo Educativo Nazionale" style="display:block;border:0"></td>`,
    '</tr></table>',
    'Trasformazioni in Movimento è un format di<br>ASD Acqua in Movimento Academy APS<br>',
    `<a href="https://instagram.com/associazionesportivaama" style="${footerLinkStyle}">@associazionesportivaama</a><br>`,
    `<a href="mailto:associazionesportivaama.asd@gmail.com" style="${footerLinkStyle}">associazionesportivaama.asd@gmail.com</a><br>`,
    `<a href="${PRIVACY_URL}" style="${footerLinkStyle}">Informativa privacy</a>`,
    '</td></tr>',
    '</table>',
    '</td></tr>',
    '</table>',
    '</body>',
    '</html>',
  ].join("\n");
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

async function verifyTurnstile(token: string, secret: string, expectedHost: string, localTest: boolean): Promise<boolean> {
  if (!secret || !token || token.length > 2048) return false;
  const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ secret, response: token }),
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error("Turnstile unavailable");
  const result = await response.json() as { success?: boolean; hostname?: string; action?: string };
  if (localTest && secret === TURNSTILE_TEST_SECRET) {
    return result.success === true && result.hostname === "example.com";
  }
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
    const localTest = isLocalRuntime(c.env) && ["localhost", "127.0.0.1"].includes(requestHost);
    if (!await verifyTurnstile(token ?? "", c.env.TURNSTILE_SECRET_KEY, host, localTest)) return back("verifica");
  } catch {
    return back("temporaneo");
  }

  const id = crypto.randomUUID();
  try {
    await c.env.DB.prepare(
      "INSERT INTO form_requests (id, project, email, name, city, news_opt_in, notice_version) VALUES (?, ?, ?, ?, ?, ?, ?)",
    ).bind(id, PROJECT, email, name, city || null, news === "on" ? 1 : 0, NOTICE_VERSION).run();
  } catch (error) {
    if (isUniqueViolation(error)) return back("gia-richiesto");
    console.error("Request storage failed", error instanceof Error ? error.name : "unknown");
    return back("temporaneo");
  }

  try {
    await c.env.EMAIL_QUEUE.send({ id });
    await c.env.DB.prepare("UPDATE form_requests SET last_enqueued_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'pending'").bind(id).run();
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
  const pending = await env.DB.prepare(
    "SELECT id FROM form_requests WHERE status = 'pending' AND last_enqueued_at IS NULL AND accepted_at < datetime('now', '-5 minutes') LIMIT 50",
  ).all<{ id: string }>();
  for (const row of pending.results) {
    await env.EMAIL_QUEUE.send({ id: row.id });
    await env.DB.prepare("UPDATE form_requests SET last_enqueued_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'pending'").bind(row.id).run();
  }
}

async function deliver(id: string, env: Bindings): Promise<void> {
  const row = await env.DB.prepare(
    "SELECT id, email, name, city, status, accepted_at FROM form_requests WHERE id = ?",
  ).bind(id).first<RequestRow>();
  if (!row || row.status !== "pending") return;

  const inbox = localEmailEndpoint(env);
  // A missing API key cannot deliver mail: keep the request for office review.
  if (!inbox && !env.RESEND_API_KEY) {
    await env.DB.prepare("UPDATE form_requests SET status = 'needs_review' WHERE id = ? AND status = 'pending'").bind(id).run();
    console.error("Resend API key missing", id);
    return;
  }
  // Resend's key only lasts 24 hours. Never retry an ambiguous send after that.
  if (Date.now() - Date.parse(`${row.accepted_at.replace(" ", "T")}Z`) > 23 * 60 * 60 * 1000) {
    await env.DB.prepare("UPDATE form_requests SET status = 'needs_review' WHERE id = ? AND status = 'pending'").bind(id).run();
    console.error("Email requires manual review", id);
    return;
  }
  const response = await fetch(inbox ?? "https://api.resend.com/emails", {
    method: "POST",
    headers: {
      ...(!inbox ? { authorization: `Bearer ${env.RESEND_API_KEY}` } : {}),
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
      html: emailHtml(row.name),
    }),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) {
    // Bad payload/credentials cannot be fixed by queue retries. Provider 429,
    // 5xx, and concurrent-idempotency conflicts may recover on a later attempt.
    if (response.status !== 429 && response.status < 500 && response.status !== 409) {
      await env.DB.prepare("UPDATE form_requests SET status = 'needs_review' WHERE id = ? AND status = 'pending'").bind(id).run();
      console.error("Permanent email provider failure", id, response.status);
      return;
    }
    throw new Error(`Temporary email provider failure: ${response.status}`);
  }
  const result = await response.json() as { id?: string };
  if (!result.id) throw new Error("Email provider returned no ID");
  await env.DB.prepare(
    "UPDATE form_requests SET status = 'sent', provider_id = ?, sent_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'pending'",
  ).bind(result.id, id).run();
}

export default {
  fetch: (request: Request, env: Bindings, ctx: ExecutionContext) => app.fetch(request, env, ctx),
  async queue(batch: MessageBatch<EmailJob>, env: Bindings) {
    for (const message of batch.messages) {
      try {
        if (batch.queue === "ama-form-email-dead") {
          await env.DB.prepare("UPDATE form_requests SET status = 'needs_review' WHERE id = ? AND status = 'pending'").bind(message.body.id).run();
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
