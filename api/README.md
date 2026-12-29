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
schema/migration/type/lint/size/test checks and a Worker deployment dry-run.
Until relocated generated types are committed, `verify:worktree` skips only the
commit-presence guard. It is not a production deployment gate.

Root `npm run dev` starts all servers; `dev:api` starts only this Worker at
127.0.0.1:8787. The dev command sets `LOCAL_API_ORIGIN` because Wrangler rewrites
custom-domain request URLs. Never deploy that binding; a manual port override
must also override it to the same loopback origin. Shared lint is in the root
Vite config; Vite+ runs the pinned Vitest tests and Wrangler runs the Worker.

Local bindings remain in gitignored `.dev.vars`, including auth/allowlist,
Resend and Turnstile secrets. Do not use real sending credentials for form
experiments. Development Turnstile needs its own widget/hostname setup; dummy
keys do not pass the API's strict action/hostname checks.
Migrations live in `drizzle/migrations` and are append-only; `form_requests` is
migration `0008_form_requests.sql`.

## Deployment

Read **`../infra/README.md`**. Root deployment verifies all apps, builds,
deploys `ama-api` first, checks secrets and smoke-tests it, then uploads the
two script-free static Workers. All package `deploy` commands delegate to that
root workflow. Wrangler Custom Domains manage DNS and certificates; no CNAMEs
or Pages are created.

`infra:apply` creates or reuses only the single `ama` D1, the two queues and
the managed Turnstile widget. The resolved real D1 ID is written only into
ignored `api/.wrangler/production/wrangler.json`. `infra:migrate` applies the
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
