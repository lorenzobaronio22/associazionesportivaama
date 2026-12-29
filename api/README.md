# Shared API Worker

`api.associazionesportivaama.org` serves Gest REST, Better Auth, MCP at `/mcp`,
and `/api/forms/trasformazioni-in-movimento`. It has no HTML/static asset
binding. The independent clients are asset-only Workers in `../gest/` and
`../project/`. Management D1 stays `DB` / `iam-app`; form requests use the separate
`REQUESTS_DB`, email queue and scheduled outbox recovery.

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

## Deployment

Read **`../infra/README.md`**. Root Vite+ deployment verifies all apps, deploys
this API first, checks it, then uploads the two script-free static Workers.
All package `deploy` commands delegate to that root workflow. Wrangler Custom
Domains manage DNS/certificates; no CNAMEs are created.

The management D1 remains named `iam-app` with its existing ID. Form D1 is
created/reused separately; its real ID is resolved into an ignored production
Wrangler config, without changing source vars/secrets or local state.
The confirmed first migration automatically provisions missing resources and
applies bookmarked append-only migrations; optional separate preparation commands
remain available. Normal releases do not implicitly migrate remote D1. Never replace the management
database, restore a local backup over production or clear production signing keys.

The API updates the **existing `iam-app` Worker**; the npm package is still
`ama-api`. Wrangler login/account discovery replace manual token setup. Existing
auth/Resend secrets remain on that Worker, and `--keep-vars` preserves the signup
binding. IaC creates/reuses Turnstile and installs its matching secret without
printing/saving it. Missing auth/email/signup bindings stop the operation. The sender stays
`IAM <no-reply@mail.associazionesportivaama.org>`; email/consent/idempotency and
indefinite registration storage are unchanged. No existing auth/email secret is
retrieved or copied, and no production JWKS is cleared.

First migration uses the confirmed maintenance command. It detaches only the
known old Gest domain before the in-place API upload, then deploys Gest; the
project domain/API route are removed only before that site's upload.
Users reload/sign in again and MCP clients reconnect to the new API `/mcp`.
Only the unused `projects-site`/`projects-api` scripts can then be retired through
a separately confirmed reference-checked operation. Active `iam-app`, D1,
queues, account credentials and all data remain intact.

Production CORS permits credentialed management calls only from the exact Gest
origin, and project form calls only from the exact projects origin. Cookies
stay host-only to the API (Secure/HttpOnly). CORS is not authentication; Better
Auth still checks sessions and trusted origins. Loopback origins are trusted
only by local API development, never by production. Preview origins need
explicit review; do not widen trust for static Worker previews.
