# AGENTS.md

Monorepo for the Associazione Sportiva AMA websites. The three apps are npm
workspaces with one root lockfile and separate deployment contracts:

- `api/` — one Hono Worker `ama-api` for Gest, MCP and project forms. Read
  `api/AGENTS.md`. Its gate is `npm run verify` from `api/`.
- `gest/` — the management client on Workers Static Assets (`ama-gest`). Read
  `gest/AGENTS.md`. Its gate is `npm run verify` from `gest/`.
- `project/` — the Astro project site on Workers Static Assets (`ama-projects`).
  Read `project/README.md`. Its gate is `npm run verify` from `project/`.

There is one D1 database named `ama`; project registrations live in the
`form_requests` table of that database. One API Worker, two asset-only Workers.

Install once with `npm ci` at the repository root. `npm run dev` starts all
three loopback servers; Ctrl+C stops them. `dev:api`, `dev:gest` and
`dev:project` run one server. Use 127.0.0.1 throughout.

Run `npm run verify` from the root to check all packages. Shared lint rules and uncached Vite+ runner settings live in `vite.config.ts`;
`npm run verify:tooling` checks their import, promise, Hook and task behavior.
Keep all tasks uncached until their inputs and side effects are reviewed.
Keep Vite+ pinned and align its Vite alias/Vitest override. Do not restore
package-local lockfiles or replace Astro with bare Vite commands. Cloudflare
work uses the `cf` CLI and each app's `cloudflare.config.ts`; do not add
Wrangler or its config files.

Deployment: read `infra/AGENTS.md` and `infra/README.md`. All three Workers use
Cloudflare Custom Domains, never CNAMEs. Only the API has backend code/bindings;
clients have assets-only configs. Root `deploy` runs the strict Vite+ gate,
deploys `ama-api`, installs missing secrets from environment/widget in memory,
smoke-tests it, then switches both static Workers. Do not add Pages setup,
legacy redirects or rollback compatibility code.

General rules for the whole repository:

- Do not edit `cloudflare.config.ts` vars or secrets; never commit `.dev.vars` or
  `.env`.
- Do not add a dependency without saying why in the change description.
- Do not deploy unless the person asked for it.
