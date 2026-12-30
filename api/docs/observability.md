# Production observability (free plan)

The API Worker uses Cloudflare's built-in **Workers Logs** and **Workers
Traces**. They are on the Workers Free plan, need no external service account,
no extra Worker and no new dependency. Configuration lives in
`api/cloudflare.config.ts`; deployment is unchanged.

## Configuration

```ts
observability: {
  enabled: true,
  redactQueryString: true,
  logs: { enabled: true, headSamplingRate: 1, invocationLogs: true, persist: true },
  traces: { enabled: true, headSamplingRate: 1, persist: true },
},
```

- Logs and traces are enabled in the same Worker. Enabling only the top-level
  flag does not enable traces.
- Sampling is 100% because this project has low traffic and every request must
  be traceable. Lower `traces.headSamplingRate` (for example `0.1`) if volume
  grows; raise it for debugging.
- `redactQueryString` keeps OAuth codes, reset tokens and other query values
  out of logged request URLs.
- No Tail Worker, Logpush destination or external exporter is configured:
  those add cost or another runtime to operate.

The two clients (`ama-gest`, `ama-projects`) are asset-only Workers with no
runtime script, so they emit no application spans or logs. Their static
requests are visible in Cloudflare's traffic analytics. All backend tracing
starts at the API Worker.

## What is traced

Automatic runtime spans cover the Worker invocation, `fetch` subrequests, D1
queries and queue operations. Custom spans add business context:

| Span | Where | Notes |
| ---- | ----- | ----- |
| `http.request` | `src/index.ts` | Every API request; method, path, status, duration |
| `form.submit` | `forms/src/index.ts` | Form route; outcome code and response status |
| `turnstile.verify` | `forms/src/index.ts` | Outbound Siteverify call |
| `db.form_request.insert` | `forms/src/index.ts` | Durable form record |
| `queue.publish` | `forms/src/index.ts` | Form submission and cron recovery |
| `queue.consume` | `forms/src/index.ts` | One span per queue message |
| `email.deliver` | `forms/src/index.ts` | One email job; outcome attribute |
| `email.provider.send` | `forms/src/index.ts` | Outbound Resend / local inbox request |
| `email.send` | `worker/email.ts` | Password reset email |
| `scheduled.reconcile` | `forms/src/index.ts` | Cron outbox recovery |

## Tracing one request across queues

1. The incoming request starts a trace in the Workers runtime. The runtime
   handles W3C `traceparent` on incoming requests and outbound subrequests.
2. Structured log lines carry `trace_id`, `span_id` and `parent_span_id` when
   the runtime provides a span. `parent_span_id` is the direct parent span, or
   the producer span for a queue delivery. Request logs also carry
   `http_method`, `http_path`, `http_status` and `duration_ms`. Form logs add
   `form_request_id` (the row ID, never the email address).
3. **Queue propagation:** `queue.publish` writes the W3C traceparent of its
   span into the queue message body as `{ id, traceparent }`. The consumer
   parses it, starts `queue.consume` and adds a span link to the producer
   span. Queue delivery runs in a new top-level invocation, so the link and
   the propagated `trace_id` in logs connect the two traces.
4. `email.deliver` and `email.provider.send` reuse the producer `trace_id` in
   their logs, so filtering logs by one `trace_id` shows the HTTP request,
   queue publish, queue consume, email delivery and provider call. Outbound
   API calls also receive a `traceparent` header.
5. Cron recovery does the same: `scheduled.reconcile` creates a root trace and
   every re-published message carries its `queue.publish` traceparent.

To investigate a report, filter Workers Logs or Traces in the Cloudflare
dashboard by `trace_id`, `form_request_id` or the `cf-ray` of the request.
The queue consumer span links back to the producer span in the trace view.

## Privacy rules

Never log request bodies, tokens, cookies, secret values, IP addresses, email
addresses or provider error bodies. Logs contain IDs, method, path without
query string, status codes, durations, outcomes and error class names only.
Existing log messages keep their Italian wording for operator readability but
are emitted as JSON lines with `level`, `service`, `event`, `timestamp` and
flat fields.

## Limits and next steps (still free tier)

- Workers Logs/Traces have plan retention limits; for long-term history export
  to a destination or use Logpush on a paid plan. Not needed for this scale.
- External services (Turnstile, Resend) receive `traceparent` but may not
  continue the trace inside their own systems; the API span still records
  their status and latency.
- If the app grows across multiple Workers, add service bindings (they reuse
  the same trace) and keep the same W3C helpers in `src/observability.ts`.
- Optional later: enable Workers Issues in the dashboard if the account shows
  it as available on the free plan; no code change is needed.
