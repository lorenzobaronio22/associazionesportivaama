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
Provisioning and remote migrations are separate explicit root stages, with
Time Travel bookmarks and append-only migrations. Never replace the management
database, restore a local backup over production or clear production signing keys.

The new Worker `ama-api` must receive its own secrets. **Reuse the former
management Worker's `BETTER_AUTH_SECRET` exactly**, and manually stage the
existing allowlist, verified sending credential and production widget secret.
Missing/incorrect allowlists must not silently open signup. The sender stays
`IAM <no-reply@mail.associazionesportivaama.org>`; email/consent/idempotency and
indefinite registration storage are unchanged. No secrets are copied by IaC.

First migration uses the confirmed maintenance command. It detaches only the
known old client domains/project API route before each static Worker upload.
Users reload/sign in again and MCP clients reconnect to the new API `/mcp`.
Unused old Worker scripts can then be retired through a separately confirmed
reference-checked operation; D1, queues and all data remain intact.

Production CORS permits credentialed management calls only from the exact Gest
origin, and project form calls only from the exact projects origin. Cookies
stay host-only to the API (Secure/HttpOnly). CORS is not authentication; Better
Auth still checks sessions and trusted origins. Loopback origins are trusted
only by local API development, never by production. Preview origins need
explicit review; do not widen trust for static Worker previews.
