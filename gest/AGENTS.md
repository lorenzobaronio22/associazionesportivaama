# Management client (Workers Static Assets)

The UI lives in `src/` and deploys as asset-only Worker `ama-gest` at
`gest.associazionesportivaama.org`. `wrangler.jsonc` has a Custom Domain and SPA
fallback, no Worker application script, server bindings or secrets. The server
lives in `../api/worker/` and deploys as `ama-api`; read `../api/AGENTS.md`
before changing server code. Only pure domain rules may be imported through
`src/lib/`; never bring D1, Drizzle, Hono or auth handlers into the browser.

Install once with root `npm ci`. Root `npm run dev` starts all three servers;
Gest uses 127.0.0.1:5173 and local API 127.0.0.1:8787. `npm run verify` here runs
typecheck, shared lint, static build and a Wrangler asset deployment dry-run.
Root `npm run verify` checks shared-rule/API changes too. Keep the root lockfile
only and preserve root `vite.config.ts` import/React Hooks rules and exemptions.

All `deploy` scripts delegate to the root verified Vite+ workflow. Read
`../infra/README.md` and `../infra/MIGRATION.md` for old-stack retirement and
data migration. Never add CNAMEs, Pages commands, backend entry points or legacy
API redirects. Static preview `assets:dev` is for routing checks, not
authenticated production tests; do not widen API CORS for it. Production API
calls use the API origin with credentials; OAuth login/consent pages stay on
this client origin.

Never commit `.env` or `.dev.vars`. Explain dependencies. Do not commit, push,
deploy or change remote resources unless asked.
