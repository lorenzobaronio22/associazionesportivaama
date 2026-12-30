import { Hono, type Context } from "hono";
import { EMAIL_FROM } from "../../src/origins";
import { isLocalRuntime, localEmailEndpoint, TURNSTILE_TEST_SECRET, type LocalBindings } from "../../src/local";
import {
  activeTrace,
  errorName,
  log,
  optionalTracing,
  parseTraceparent,
  spanTraceparent,
  withSpan,
  type TraceCarrier,
} from "../../src/observability";
import { EMAIL_SUBJECT, SITE_ORIGIN, emailHtml, emailText } from "./email-content";

type EmailJob = { id: string; traceparent?: string };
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
const LOCAL_ORIGIN_PATTERN = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/;
const CITIES = ["Solo online, per ora", "Modena", "Bologna", "Milano", "Varese"];
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const NOTICE_VERSION = "2026-12-28";
const MAX_BODY_BYTES = 4096;
const OFFICE_EMAIL = "amministrazione.ama.asd@gmail.com";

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

function tracingOf(c: Context): Tracing | undefined {
  return optionalTracing(() => (c.executionCtx as unknown as { tracing?: Tracing }).tracing);
}

function outcomeOf(location: string | null): string | undefined {
  if (!location) return undefined;
  try {
    return new URL(location).searchParams.get("esito") ?? "ok";
  } catch {
    return undefined;
  }
}

function queueMessage(id: string, span: Span | null): EmailJob {
  const traceparent = spanTraceparent(span);
  return traceparent ? { id, traceparent } : { id };
}

async function publishEmailJob(env: Bindings, id: string, tracing: Tracing | undefined): Promise<void> {
  await withSpan(tracing, "queue.publish", {
    "messaging.system": "cloudflare-queues",
    "messaging.destination.name": "ama-form-email",
    "form.request.id": id,
  }, async (span) => {
    await env.EMAIL_QUEUE.send(queueMessage(id, span));
  });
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

async function verifyTurnstile(
  token: string,
  secret: string,
  expectedHost: string,
  localTest: boolean,
  tracing: Tracing | undefined,
): Promise<boolean> {
  if (!secret || !token || token.length > 2048) return false;
  return await withSpan(tracing, "turnstile.verify", { "turnstile.hostname": expectedHost }, async (span) => {
    const traceparent = spanTraceparent(span);
    const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "content-type": "application/json", ...(traceparent ? { traceparent } : {}) },
      body: JSON.stringify({ secret, response: token }),
      signal: AbortSignal.timeout(5000),
    });
    span?.setAttribute("http.response.status_code", response.status);
    if (!response.ok) throw new Error("Turnstile unavailable");
    const result = await response.json() as { success?: boolean; hostname?: string; action?: string };
    if (localTest && secret === TURNSTILE_TEST_SECRET) {
      return result.success === true && result.hostname === "example.com";
    }
    return result.success === true && result.hostname === expectedHost && result.action === PROJECT;
  });
}

app.get("/api/health", (c) => c.json({ ok: true }));

app.use(FORM_PATH, async (c, next) => {
  await withSpan(tracingOf(c), "form.submit", { "form.project": PROJECT }, async (span, trace) => {
    await next();
    span?.setAttribute("http.response.status_code", c.res.status);
    log("info", "form.request.handled", {
      ...trace,
      http_status: c.res.status,
      outcome: outcomeOf(c.res.headers.get("location")),
    });
  });
});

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

  const tracing = tracingOf(c);
  try {
    const requestHost = new URL(c.req.url).hostname;
    const host = ["localhost", "127.0.0.1"].includes(requestHost)
      ? new URL(siteOrigin(c)).hostname : new URL(SITE_ORIGIN).hostname;
    const localTest = isLocalRuntime(c.env) && ["localhost", "127.0.0.1"].includes(requestHost);
    if (!await verifyTurnstile(token ?? "", c.env.TURNSTILE_SECRET_KEY, host, localTest, tracing)) return back("verifica");
  } catch {
    return back("temporaneo");
  }

  const id = crypto.randomUUID();
  try {
    await withSpan(tracing, "db.form_request.insert", { "db.system": "d1", "db.operation": "insert" }, async () => {
      await c.env.DB.prepare(
        "INSERT INTO form_requests (id, project, email, name, city, news_opt_in, notice_version) VALUES (?, ?, ?, ?, ?, ?, ?)",
      ).bind(id, PROJECT, email, name, city || null, news === "on" ? 1 : 0, NOTICE_VERSION).run();
    });
  } catch (error) {
    if (isUniqueViolation(error)) return back("gia-richiesto");
    log("error", "form.request.store_failed", { ...activeTrace(tracing), form_request_id: id, error_name: errorName(error) });
    return back("temporaneo");
  }

  try {
    await publishEmailJob(c.env, id, tracing);
    await c.env.DB.prepare("UPDATE form_requests SET last_enqueued_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'pending'").bind(id).run();
  } catch {
    // The durable pending record is recovered by the scheduled handler.
    log("error", "form.request.enqueue_failed", { ...activeTrace(tracing), form_request_id: id });
    return back("temporaneo");
  }
  log("info", "form.request.queued", { ...activeTrace(tracing), form_request_id: id });
  return c.redirect(target(THANK_YOU_PATH), 303);
});

// The database record is the outbox. Re-publishing is safe: the consumer and
// Resend both use the stable request ID for de-duplication.
async function reconcile(env: Bindings, tracing?: Tracing): Promise<void> {
  await withSpan(tracing, "scheduled.reconcile", {}, async (span, trace) => {
    const pending = await env.DB.prepare(
      "SELECT id FROM form_requests WHERE status = 'pending' AND last_enqueued_at IS NULL AND accepted_at < datetime('now', '-5 minutes') LIMIT 50",
    ).all<{ id: string }>();
    span?.setAttribute("form.pending_count", pending.results.length);
    for (const row of pending.results) {
      await publishEmailJob(env, row.id, tracing);
      await env.DB.prepare("UPDATE form_requests SET last_enqueued_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'pending'").bind(row.id).run();
    }
    if (pending.results.length > 0) {
      log("info", "scheduled.reconcile.completed", { ...trace, pending_count: pending.results.length });
    }
  });
}

async function deliver(
  id: string,
  env: Bindings,
  tracing?: Tracing,
  correlation?: TraceCarrier | null,
): Promise<void> {
  await withSpan(tracing, "email.deliver", { "form.request.id": id }, async (span, trace) => {
    const row = await env.DB.prepare(
      "SELECT id, email, name, city, status, accepted_at FROM form_requests WHERE id = ?",
    ).bind(id).first<RequestRow>();
    if (!row || row.status !== "pending") {
      span?.setAttribute("email.outcome", "skipped");
      return;
    }

    const inbox = localEmailEndpoint(env);
    // A missing API key cannot deliver mail: keep the request for office review.
    if (!inbox && !env.RESEND_API_KEY) {
      await env.DB.prepare("UPDATE form_requests SET status = 'needs_review' WHERE id = ? AND status = 'pending'").bind(id).run();
      log("warn", "email.needs_review", { ...trace, form_request_id: id, reason: "missing_api_key" });
      span?.setAttribute("email.outcome", "needs_review");
      return;
    }
    // Resend's key only lasts 24 hours. Never retry an ambiguous send after that.
    if (Date.now() - Date.parse(`${row.accepted_at.replace(" ", "T")}Z`) > 23 * 60 * 60 * 1000) {
      await env.DB.prepare("UPDATE form_requests SET status = 'needs_review' WHERE id = ? AND status = 'pending'").bind(id).run();
      log("warn", "email.needs_review", { ...trace, form_request_id: id, reason: "expired" });
      span?.setAttribute("email.outcome", "needs_review");
      return;
    }
    const response = await withSpan(tracing, "email.provider.send", {
      "http.request.method": "POST",
      "server.address": inbox ? "127.0.0.1" : "api.resend.com",
      "form.request.id": id,
    }, async (providerSpan) => {
      const traceparent = spanTraceparent(providerSpan);
      const result = await fetch(inbox ?? "https://api.resend.com/emails", {
        method: "POST",
        headers: {
          ...(!inbox ? { authorization: `Bearer ${env.RESEND_API_KEY}` } : {}),
          "content-type": "application/json",
          "Idempotency-Key": `project-form/${id}`,
          ...(traceparent ? { traceparent } : {}),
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
      providerSpan?.setAttribute("http.response.status_code", result.status);
      if (!result.ok) providerSpan?.setStatus({ code: "error" });
      return result;
    }, { correlation });
    if (!response.ok) {
      // Bad payload/credentials cannot be fixed by queue retries. Provider 429,
      // 5xx, and concurrent-idempotency conflicts may recover on a later attempt.
      if (response.status !== 429 && response.status < 500 && response.status !== 409) {
        await env.DB.prepare("UPDATE form_requests SET status = 'needs_review' WHERE id = ? AND status = 'pending'").bind(id).run();
        log("error", "email.provider_failed", {
          ...trace,
          form_request_id: id,
          http_status: response.status,
          permanent: true,
        });
        span?.setAttribute("email.outcome", "needs_review");
        return;
      }
      span?.setAttribute("email.outcome", "retry");
      throw new Error(`Temporary email provider failure: ${response.status}`);
    }
    const result = await response.json() as { id?: string };
    if (!result.id) throw new Error("Email provider returned no ID");
    await env.DB.prepare(
      "UPDATE form_requests SET status = 'sent', provider_id = ?, sent_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'pending'",
    ).bind(result.id, id).run();
    span?.setAttribute("email.outcome", "sent");
    log("info", "email.sent", { ...trace, form_request_id: id });
  }, { correlation });
}

export default {
  fetch: (request: Request, env: Bindings, ctx: ExecutionContext) => app.fetch(request, env, ctx),
  async queue(batch: MessageBatch<EmailJob>, env: Bindings, ctx?: ExecutionContext) {
    const tracing = optionalTracing(() => ctx?.tracing);
    for (const message of batch.messages) {
      const parent = parseTraceparent(message.body.traceparent);
      await withSpan(tracing, "queue.consume", {
        "messaging.system": "cloudflare-queues",
        "messaging.destination.name": batch.queue,
        "messaging.message.id": message.id,
        "messaging.message.attempt": message.attempts,
        "form.request.id": message.body.id,
      }, async (span, trace) => {
        try {
          if (batch.queue === "ama-form-email-dead") {
            await env.DB.prepare("UPDATE form_requests SET status = 'needs_review' WHERE id = ? AND status = 'pending'").bind(message.body.id).run();
            log("warn", "email.manual_review", { ...trace, form_request_id: message.body.id, reason: "dead_letter" });
            span?.setAttribute("queue.outcome", "dead_letter");
          } else {
            await deliver(message.body.id, env, tracing, parent);
            span?.setAttribute("queue.outcome", "ack");
          }
          message.ack();
        } catch (error) {
          log("error", "email.attempt_failed", {
            ...trace,
            form_request_id: message.body.id,
            attempt: message.attempts,
            error_name: errorName(error),
          });
          span?.setAttribute("queue.outcome", "retry");
          span?.setStatus({ code: "error" });
          message.retry();
        }
      }, { parent });
    }
  },
  async scheduled(_event: ScheduledEvent, env: Bindings, ctx?: ExecutionContext) {
    await reconcile(env, optionalTracing(() => ctx?.tracing));
  },
};
