import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import worker from "./index";
import { TURNSTILE_TEST_SECRET } from "../../src/local";
import { parseTraceparent } from "../../src/observability";

const SITE = "https://projects.associazionesportivaama.org";
const FORM = "https://api.associazionesportivaama.org/api/forms/trasformazioni-in-movimento";
const BACK = `${SITE}/trasformazioni-in-movimento/`;
const VALID = { nome: "Giulia", email: "Giulia@Example.com", citta: "Modena", privacy: "on", "cf-turnstile-response": "valid-token" };

type Row = { id: string; project: string; email: string; name: string; city: string | null; news_opt_in: number; status: string; accepted_at: string; last_enqueued_at: string | null; provider_id?: string };
let rows: Row[];
let queue: { id: string; traceparent?: string }[];
let enqueueFails: boolean;
let rateAllowed: boolean;
let providerCalls: Array<{ headers: Headers; body: Record<string, unknown> }>;
let providerResponse: { status: number; body: object };

const db = {
  prepare(sql: string) {
    let args: unknown[] = [];
    const statement = {
      bind(...values: unknown[]) { args = values; return statement; },
      async run() {
        if (sql.startsWith("INSERT")) {
          const [id, project, email, name, city, news_opt_in] = args as [string, string, string, string, string | null, number];
          if (rows.some((r) => r.project === project && r.email === email)) throw new Error("UNIQUE constraint failed: form_requests.project, form_requests.email");
          rows.push({ id, project, email, name, city, news_opt_in, status: "pending", accepted_at: new Date().toISOString().slice(0, 19).replace("T", " "), last_enqueued_at: null });
        } else {
          const id = args[args.length - 1];
          const row = rows.find((r) => r.id === id);
          if (row && row.status === "pending") {
            if (sql.includes("last_enqueued_at")) row.last_enqueued_at = "now";
            if (sql.includes("needs_review")) row.status = "needs_review";
            if (sql.includes("status = 'sent'")) { row.status = "sent"; row.provider_id = args[0] as string; }
          }
        }
        return { success: true };
      },
      async first() { return rows.find((r) => r.id === args[0]) ?? null; },
      async all() { return { results: rows.filter((r) => r.status === "pending" && !r.last_enqueued_at).map(({ id }) => ({ id })) }; },
    };
    return statement;
  },
};
const env = {
  DB: db,
  EMAIL_QUEUE: { async send(message: { id: string }) { if (enqueueFails) throw new Error("Queue unavailable"); queue.push(message); } },
  FORM_RATE_LIMITER: { async limit() { return { success: rateAllowed }; } },
  TURNSTILE_SECRET_KEY: "test-secret",
  RESEND_API_KEY: "test-api-key",
} as unknown as Parameters<typeof worker.fetch>[1];

function postForm(fields: Record<string, string> = VALID, origin: string | null = SITE, url = FORM) {
  const headers: Record<string, string> = { "content-type": "application/x-www-form-urlencoded", "cf-connecting-ip": "192.0.2.1" };
  if (origin) headers.origin = origin;
  return worker.fetch(new Request(url, { method: "POST", headers, body: new URLSearchParams(fields) }), env, {} as ExecutionContext);
}
function message(id: string) {
  const ack = vi.fn(); const retry = vi.fn();
  return { body: { id }, ack, retry };
}
async function consume(queueName = "ama-form-email") {
  const msg = message(queue[0].id);
  await worker.queue({ queue: queueName, messages: [msg] } as unknown as MessageBatch<{ id: string }>, env);
  return msg;
}

beforeEach(() => {
  rows = []; queue = []; enqueueFails = false; rateAllowed = true; providerCalls = [];
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-28T12:00:00Z"));
  env.RESEND_API_KEY = "test-api-key";
  env.TURNSTILE_SECRET_KEY = "test-secret";
  delete env.LOCAL_API_ORIGIN;
  delete env.LOCAL_EMAIL_ORIGIN;
  providerResponse = { status: 200, body: { id: "resend-id" } };
  vi.stubGlobal("fetch", vi.fn(async (input: string, init: RequestInit) => {
    if (input.includes("siteverify")) return Response.json({ success: init.body?.toString().includes("valid-token"), hostname: "projects.associazionesportivaama.org", action: "trasformazioni-in-movimento" });
    providerCalls.push({ headers: new Headers(init.headers), body: JSON.parse(init.body as string) });
    return Response.json(providerResponse.body, { status: providerResponse.status });
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe("form submission", () => {
  it("accepts a valid request, stores consent and queues one email", async () => {
    const res = await postForm({ ...VALID, novita: "on" });
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe(`${BACK}grazie/`);
    expect(rows[0]).toMatchObject({ email: "giulia@example.com", news_opt_in: 1, status: "pending" });
    expect(queue).toEqual([{ id: rows[0].id }]);
    expect(providerCalls).toHaveLength(0);
  });
  it("rejects invalid fields and missing consent", async () => {
    for (const fields of [{ ...VALID, nome: " " }, { ...VALID, email: "invalid" }, { ...VALID, privacy: "" }, { ...VALID, citta: "Roma" }, { ...VALID, novita: "yes" }]) {
      const res = await postForm(fields);
      expect(res.headers.get("location")).toBe(`${BACK}?esito=campi#iscrizione`);
    }
    expect(rows).toHaveLength(0);
  });
  it("limits requests by client IP before challenge and storage", async () => {
    rateAllowed = false;
    const res = await postForm();
    expect(res.headers.get("location")).toBe(`${BACK}?esito=limite#iscrizione`);
    expect(rows).toHaveLength(0);
  });
  it("rejects missing or invalid challenge before storage", async () => {
    const res = await postForm({ ...VALID, "cf-turnstile-response": "fake" });
    expect(res.headers.get("location")).toBe(`${BACK}?esito=verifica#iscrizione`);
    expect(rows).toHaveLength(0);
  });
  it("prevents duplicates regardless of case and never requeues them", async () => {
    await postForm();
    const res = await postForm({ ...VALID, email: "  giulia@example.com  " });
    expect(res.headers.get("location")).toBe(`${BACK}?esito=gia-richiesto#iscrizione`);
    expect(queue).toHaveLength(1);
  });
  it("keeps the durable request if queue publishing fails so the schedule can recover it", async () => {
    enqueueFails = true;
    const res = await postForm();
    expect(res.headers.get("location")).toBe(`${BACK}?esito=temporaneo#iscrizione`);
    expect(rows[0].last_enqueued_at).toBeNull();
    enqueueFails = false;
    await worker.scheduled({} as ScheduledEvent, env);
    expect(queue).toHaveLength(1);
  });
  it("redirects to localhost only when the API is local", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(Response.json({ success: true, hostname: "127.0.0.1", action: "trasformazioni-in-movimento" }));
    const res = await postForm(VALID, "http://127.0.0.1:4321", "http://127.0.0.1:8787/api/forms/trasformazioni-in-movimento");
    expect(res.headers.get("location")).toBe("http://127.0.0.1:4321/trasformazioni-in-movimento/grazie/");
  });
  it("never redirects a production API request to a localhost Origin", async () => {
    const res = await postForm(VALID, "http://127.0.0.1:4321");
    expect(res.headers.get("location")).toBe(`${BACK}grazie/`);
  });
  it("accepts official dummy responses only with the explicit local runtime and test secret", async () => {
    env.TURNSTILE_SECRET_KEY = TURNSTILE_TEST_SECRET;
    const dummy = { success: true, hostname: "example.com" };
    vi.mocked(fetch).mockResolvedValueOnce(Response.json(dummy));
    const production = await postForm();
    expect(production.headers.get("location")).toContain("esito=verifica");
    const localUrl = "http://127.0.0.1:8787/api/forms/trasformazioni-in-movimento";
    vi.mocked(fetch).mockResolvedValueOnce(Response.json(dummy));
    const unconfigured = await postForm(VALID, "http://127.0.0.1:4321", localUrl);
    expect(unconfigured.headers.get("location")).toContain("esito=verifica");
    env.LOCAL_API_ORIGIN = "http://127.0.0.1:8787";
    vi.mocked(fetch).mockResolvedValueOnce(Response.json(dummy));
    const local = await postForm(VALID, "http://127.0.0.1:4321", localUrl);
    expect(local.headers.get("location")).toBe("http://127.0.0.1:4321/trasformazioni-in-movimento/grazie/");
  });
  it("still rejects failed challenges in local test mode", async () => {
    env.LOCAL_API_ORIGIN = "http://127.0.0.1:8787";
    env.TURNSTILE_SECRET_KEY = TURNSTILE_TEST_SECRET;
    vi.mocked(fetch).mockResolvedValueOnce(Response.json({ success: false, hostname: "example.com" }));
    const response = await postForm(VALID, "http://127.0.0.1:4321", "http://127.0.0.1:8787/api/forms/trasformazioni-in-movimento");
    expect(response.headers.get("location")).toContain("esito=verifica");
    expect(rows).toHaveLength(0);
  });
  it("rejects mismatched real hostname or action", async () => {
    for (const result of [
      { success: true, hostname: "example.com", action: "trasformazioni-in-movimento" },
      { success: true, hostname: "projects.associazionesportivaama.org", action: "other-action" },
    ]) {
      vi.mocked(fetch).mockResolvedValueOnce(Response.json(result));
      expect((await postForm()).headers.get("location")).toContain("esito=verifica");
    }
    expect(rows).toHaveLength(0);
  });
});

describe("queued delivery", () => {
  it("captures the full form email locally, even if a real provider key was inherited", async () => {
    await postForm();
    env.LOCAL_API_ORIGIN = "http://127.0.0.1:8787";
    env.LOCAL_EMAIL_ORIGIN = "http://127.0.0.1:8790";
    const msg = await consume();
    expect(msg.ack).toHaveBeenCalledOnce();
    expect(rows[0].status).toBe("sent");
    const [url, init] = vi.mocked(fetch).mock.calls.at(-1)!;
    expect(url).toBe("http://127.0.0.1:8790/api/messages");
    expect(new Headers(init?.headers).has("authorization")).toBe(false);
    expect(providerCalls[0].body).toMatchObject({ cc: ["amministrazione.ama.asd@gmail.com"], html: expect.any(String) });
  });
  it("never falls back to Resend if the local inbox is missing or fails", async () => {
    await postForm();
    env.LOCAL_API_ORIGIN = "http://127.0.0.1:8787";
    const missing = await consume();
    expect(missing.retry).toHaveBeenCalledOnce();
    expect(providerCalls).toHaveLength(0);
    env.LOCAL_EMAIL_ORIGIN = "http://127.0.0.1:8790";
    vi.mocked(fetch).mockRejectedValueOnce(new Error("Inbox offline"));
    const offline = await consume();
    expect(offline.retry).toHaveBeenCalledOnce();
    expect(rows[0].status).toBe("pending");
    expect(providerCalls).toHaveLength(0);
  });
  it("personalizes the plain-text email, sends one CC and routes replies to the office", async () => {
    await postForm({ ...VALID, nome: "  Giulia  Bianchi  " });
    const msg = await consume();
    expect(msg.ack).toHaveBeenCalled();
    expect(msg.retry).not.toHaveBeenCalled();
    expect(rows[0]).toMatchObject({ status: "sent", provider_id: "resend-id" });
    expect(providerCalls).toHaveLength(1);
    expect(providerCalls[0].body).toMatchObject({
      from: "Associazione Sportiva AMA <no-reply@mail.associazionesportivaama.org>",
      to: ["giulia@example.com"],
      cc: ["amministrazione.ama.asd@gmail.com"],
      reply_to: "amministrazione.ama.asd@gmail.com",
      subject: "Trasformazioni in Movimento: completa la tua iscrizione",
    });
    const text = providerCalls[0].body.text;
    expect(text).toContain("Ciao Giulia Bianchi,\ngrazie per aver scelto Trasformazioni in Movimento.");
    expect(text).toContain("https://forms.gle/PD3XP2pLDn9Mpw418");
    expect(text).toContain("25 € valida per 12 mesi");
    expect(text).toContain("• tutti gli appuntamenti online del cerchio");
    expect(text).toContain("Il team di A.M.A.\nASD Acqua in Movimento Academy APS");
    expect(providerCalls[0].headers.get("Idempotency-Key")).toBe(`project-form/${rows[0].id}`);
    await consume();
    expect(providerCalls).toHaveLength(1);
  });
  it("sends an HTML email with the design layout, absolute logos and the shared footer", async () => {
    await postForm({ ...VALID, nome: "Giulia Bianchi" });
    await consume();
    const html = String(providerCalls[0].body.html);
    expect(providerCalls[0].body.html).toEqual(expect.any(String));
    expect(html).toContain("Ciao Giulia Bianchi,");
    expect(html).toContain("Ci siamo quasi.");
    expect(html).toContain("Manca solo la tua tessera.");
    expect(html).toContain("25 €");
    expect(html).toContain('href="https://forms.gle/PD3XP2pLDn9Mpw418"');
    expect(html).toContain('src="https://projects.associazionesportivaama.org/assets/email-logo-trasformazioni.png"');
    expect(html).toContain('src="https://projects.associazionesportivaama.org/assets/email-logo-ama-bianco.png"');
    expect(html).toContain('src="https://projects.associazionesportivaama.org/assets/email-logo-csen.png"');
    expect(html).toContain("Trasformazioni in Movimento è un format di<br>ASD Acqua in Movimento Academy APS");
    expect(html).toContain("https://instagram.com/associazionesportivaama");
    expect(html).toContain("mailto:associazionesportivaama.asd@gmail.com");
    expect(html).toContain('href="https://projects.associazionesportivaama.org/trasformazioni-in-movimento/privacy/"');
  });
  it("escapes the name in the HTML email", async () => {
    await postForm({ ...VALID, nome: "Giulia <b>& \"Rossi\"" });
    await consume();
    const html = String(providerCalls[0].body.html);
    expect(html).toContain("Ciao Giulia &lt;b&gt;&amp; &quot;Rossi&quot;,");
    expect(html).not.toContain("Giulia <b>");
  });
  it("does not send without this Worker's Resend API key", async () => {
    env.RESEND_API_KEY = undefined;
    await postForm();
    const msg = await consume();
    expect(msg.ack).toHaveBeenCalled();
    expect(rows[0].status).toBe("needs_review");
    expect(providerCalls).toHaveLength(0);
  });
  it("retries temporary provider failures with the same idempotency key", async () => {
    await postForm();
    providerResponse = { status: 503, body: {} };
    const msg = await consume();
    expect(msg.retry).toHaveBeenCalled();
    expect(rows[0].status).toBe("pending");
    providerResponse = { status: 200, body: { id: "resend-id" } };
    await consume();
    expect(rows[0].status).toBe("sent");
    expect(providerCalls[0].headers.get("Idempotency-Key")).toBe(providerCalls[1].headers.get("Idempotency-Key"));
  });
  it("moves exhausted queue deliveries to manual review", async () => {
    await postForm();
    await consume("ama-form-email-dead");
    expect(rows[0].status).toBe("needs_review");
  });
});

function fakeTracing() {
  const spans: Array<{
    name: string;
    context: { traceId: string; spanId: string; traceFlags: number };
    links: Array<{ context: { traceId: string; spanId: string; traceFlags: number } }>;
  }> = [];
  let active: object | undefined;
  let sequence = 10;
  const makeSpan = (name: string) => {
    const context = { traceId: "a".repeat(32), spanId: sequence.toString(16).padStart(16, "0"), traceFlags: 1 };
    sequence += 1;
    const record = { name, context, links: [] as Array<{ context: typeof context }> };
    spans.push(record);
    const span = {
      spanContext: () => context,
      setAttribute: () => span,
      setAttributes: () => span,
      recordException: () => {},
      setStatus: () => span,
      updateName: () => span,
      addLink: (link: { context: typeof context }) => {
        record.links.push(link);
        return span;
      },
      addLinks: () => span,
      end: () => {},
      isTraced: true,
    };
    return { span, record };
  };
  const tracing = {
    enterSpan: async (name: string, callback: (...args: unknown[]) => unknown, ...args: unknown[]) => {
      const { span } = makeSpan(name);
      const previous = active;
      active = span;
      try {
        return await callback(span, ...args);
      } finally {
        active = previous;
      }
    },
    startSpan: (name: string) => makeSpan(name).span,
    getActiveSpan: () => active,
    withActiveSpan: (_span: object, callback: (...args: unknown[]) => unknown, ...args: unknown[]) => callback(...args),
  };
  return { tracing: tracing as unknown as Tracing, spans };
}

describe("distributed tracing", () => {
  it("propagates one trace through the queue message, consumer link and provider request", async () => {
    const { tracing, spans } = fakeTracing();
    const ctx = { tracing } as unknown as ExecutionContext;
    const headers = {
      "content-type": "application/x-www-form-urlencoded",
      "cf-connecting-ip": "192.0.2.1",
      origin: SITE,
    };
    const res = await worker.fetch(
      new Request(FORM, { method: "POST", headers, body: new URLSearchParams(VALID) }),
      env,
      ctx,
    );
    expect(res.status).toBe(303);
    expect(queue).toHaveLength(1);
    const parent = parseTraceparent(queue[0].traceparent);
    expect(parent).not.toBeNull();
    const publish = spans.find((span) => span.name === "queue.publish");
    expect(publish?.context.spanId).toBe(parent?.spanId);

    const ack = vi.fn();
    const retry = vi.fn();
    const msg = { body: { id: queue[0].id, traceparent: queue[0].traceparent }, ack, retry };
    await worker.queue(
      { queue: "ama-form-email", messages: [msg] } as unknown as MessageBatch<{ id: string; traceparent?: string }>,
      env,
      ctx,
    );
    expect(ack).toHaveBeenCalledOnce();
    const consume = spans.find((span) => span.name === "queue.consume");
    expect(consume?.links).toEqual([{ context: parent }]);
    const provider = spans.find((span) => span.name === "email.provider.send");
    expect(provider).toBeDefined();
    expect(providerCalls[0].headers.get("traceparent")).toMatch(/^00-[0-9a-f]{32}-[0-9a-f]{16}-01$/);
  });
});

describe("health", () => {
  it("responds without dependencies", async () => {
    const res = await worker.fetch(new Request(`${SITE}/api/health`), env, {} as ExecutionContext);
    expect(await res.json()).toEqual({ ok: true });
  });
});
