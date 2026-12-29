# Gest · management client

A static React/Vite app served by Workers Static Assets on
`https://gest.associazionesportivaama.org`, Worker `ama-gest`. Its Wrangler
configuration has only a Custom Domain and static assets with SPA fallback:
**no backend script, bindings or secrets**. The backend/auth/MCP live in
`../api/` at `https://api.associazionesportivaama.org`. Browser requests include
credentials; cookies stay host-only to the API. Only pure API domain rules are
included in the client build.

From the repository root:

```bash
npm ci
npm run dev                     # API + Gest + project; Ctrl+C stops them
npm run dev:gest                 # UI at http://127.0.0.1:5173
npm --workspace gest run verify # typecheck, lint, build and Worker asset dry-run
```

Shared Vite+ lint lives in `../vite.config.ts`, including the browser import
allowlist and React Hooks checks. Keep the root lockfile only. Production builds
use the exact API origin. Reviewed preview overrides still require a matching
API allowlist; do not trust arbitrary previews or mix localhost/127.0.0.1.

`npm run deploy` here delegates to the **root verified Vite+ release**, deploying
API first and then both static Workers. First migration from the previous
mixed management Worker requires the root maintenance command documented in
`../infra/README.md`: it automatically prepares missing resources, frees Gest's
domain, updates existing `iam-app` in place with preserved auth credentials,
then uploads this client. Wrangler login replaces manual token/account setup. Wrangler manages DNS/certificates; no CNAMEs, Pages setup,
legacy API redirects or old-architecture rollback layer are used.

`npm run assets:dev` serves a built static preview on 127.0.0.1:8788, for routing
checks only. Use normal root dev servers for local sign-in. SPA fallback keeps
`/login`, `/consent`, `/reimposta-password` and other client routes available.
Existing users sign in again after the API-origin migration; MCP clients
reconnect to the new API `/mcp`. Never deploy the retired mixed UI/API config.
