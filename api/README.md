# Shared API Worker

`api.associazionesportivaama.org` serves Gest REST, Better Auth, MCP at `/mcp`,
and `/api/forms/trasformazioni-in-movimento`. It deploys as Worker `ama-api`
(npm package `ama-api`) and has no HTML/static asset binding. The independent
clients are asset-only Workers in `../gest/` and `../project/`.

One D1 database named `ama` is bound as `DB`. It holds management/auth tables
and the project `form_requests` table. The email queues are `ama-form-email`
and its dead-letter queue; scheduled recovery uses the same `form_requests`
outbox.

| Domain vocabulary | Values                                                                                                         |
| ----------------- | -------------------------------------------------------------------------------------------------------------- |
| ruolo             | <!-- ruoli:start -->socio, tesserato, atleta, volontario, professionista, sponsor, associato<!-- ruoli:end --> |

## Local checks

Install once with root `npm ci`. `npm run verify` here is the full offline gate:
schema/migration/type/lint/size/test checks, a production build and a Worker
deployment dry-run.

Root `npm run dev` starts all servers; `dev:api` starts only this Worker at
127.0.0.1:8787. The `development` mode of `cloudflare.config.ts` sets
`LOCAL_API_ORIGIN` for the custom-domain request URLs. Never deploy any `LOCAL_`
binding. The supported local ports are fixed. Shared lint is in the root Vite
config; Vite+ runs the pinned Vitest tests and, with
`@cloudflare/vite-plugin`, the local Worker. The local Worker handles CORS
preflights itself so credentialed browser login uses the same origin checks.

The launcher generates an ignored local-only auth secret, applies local
migrations and captures all email at `http://127.0.0.1:8790`. It does not load
existing `.dev.vars`/`.env` or process secrets as Worker bindings; those files
are untouched. Development uses official Turnstile test keys and calls
Siteverify. Dummy hostname/action handling is allowed only with the explicit
local runtime and the exact test secret; production checks are unchanged.
Queue consumers run locally; cron recovery is on demand through
`/cdn-cgi/local/scheduled?cron=*/5+*+*+*+*`, not automatic wall-clock scheduling.
Use root `npm run verify:local` with all dev servers running for live local
feature checks; offline tests cover provider failures, retry/dead-letter
handling and validation.

See the root [local development and snapshot guide](../README.md#local-development).
Root `npm run db:pull -- --replace` exports production read-only, validates it,
backs up existing local D1 and imports a migrated copy. Separate `db:snapshot`
and `db:restore` commands are also available. Exports need a
[Cloudflare API token](../infra/README.md#api-token). From this package, `db:backup`,
`db:pull`, `db:restore` and `db:check-backup -- <backup-path>` use the same safe
workflow. Stop dev first; production data remains private under ignored
`backups/snapshots/`. Sessions, OAuth state and encrypted signing keys are
cleared only in the local copy, never production. SQL and SQLite backups work.
Migrations live in `drizzle/migrations` and are append-only; `form_requests` is
migration `0008_form_requests.sql`.

## Observability

Production uses built-in Workers Logs and Traces on the free plan, configured in
`cloudflare.config.ts` with full sampling and query-string redaction. Every
request is a span in `src/index.ts`; form, Turnstile, D1 and queue work add
custom spans. W3C `traceparent` travels in queue message bodies and outbound
requests, and structured JSON logs carry `trace_id`, `span_id` and
`parent_span_id` so one request can be followed across the queue. See
`docs/observability.md` for the span map, privacy rules and investigation steps.

## Deployment

Read **`../infra/README.md`**. Root deployment verifies all apps, builds,
deploys `ama-api` first, checks secrets and smoke-tests it, then uploads the
two script-free static Workers. All package `deploy` commands delegate to that
root workflow. Cloudflare Custom Domains manage DNS and certificates; no CNAMEs
or Pages are created.

`infra:apply` creates or reuses only the single `ama` D1, the two queues and
the managed Turnstile widget. The real D1 ID is resolved at deploy time and
never written into source. `infra:migrate` applies the
bookmarked append-only migrations; normal releases never migrate remote D1
implicitly. Never replace the database, restore a local backup over production
or clear production signing keys.

A new `ama-api` Worker needs `BETTER_AUTH_SECRET`, `RESEND_API_KEY`,
`TURNSTILE_SECRET_KEY` and `ALLOWED_EMAILS`. IaC installs the matching Turnstile
secret from the managed widget in memory. The other three come from environment
values on first deploy and are never logged or stored. The sender stays
`Associazione Sportiva AMA <no-reply@mail.associazionesportivaama.org>`; email, consent, idempotency
and indefinite registration storage are unchanged.

The HTML form confirmation email loads its logos from
`https://projects.associazionesportivaama.org/assets/email-logo-trasformazioni.png`,
`email-logo-ama-bianco.png` and `email-logo-csen.png`. The project site must be
deployed with these files before the API email HTML goes live, otherwise
recipients see broken logos. Root `npm run deploy` uploads `ama-api` before
`ama-projects`, so on the release that adds or changes these PNGs, make sure the
project site is live with them before the new email HTML sends.

Production CORS permits credentialed management calls only from the exact Gest
origin, and project form calls only from the exact projects origin. Cookies
stay host-only to the API (Secure/HttpOnly). CORS is not authentication; Better
Auth still checks sessions and trusted origins. Loopback origins are trusted
only by local API development, never by production.
