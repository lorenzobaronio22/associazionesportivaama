# AGENTS.md

Monorepo for the Associazione Sportiva AMA websites. The three apps are npm
workspaces with one root lockfile and separate deployment contracts:

- `api/` — one Hono Worker for Gest, MCP and project forms. Read `api/AGENTS.md`.
  Its gate is `npm run verify` from `api/`.
- `gest/` — the management client on Workers Static Assets. Read
  `gest/AGENTS.md`. Its gate is `npm run verify` from `gest/`.
- `project/` — the Astro project site on Workers Static Assets.
  Read `project/README.md`. Its gate is `npm run verify` from `project/`.

Install once with `npm ci` at the repository root. `npm run dev` starts all
three loopback servers; Ctrl+C stops them. `dev:api`, `dev:gest` and
`dev:project` run one server. Use 127.0.0.1 throughout.

Run `npm run verify` from the root to check all packages. While generated types
are uncommitted, `verify:worktree` skips only their commit-presence guard.
Shared lint rules and uncached Vite+ runner settings live in `vite.config.ts`;
`npm run verify:tooling` checks their import, promise, Hook and task behavior.
Keep all tasks uncached until their inputs and side effects are reviewed.
Keep Vite+ pinned and align its Vite alias/Vitest override. Do not restore
package-local lockfiles or replace Astro/Wrangler with bare Vite commands.

Deployment: read `infra/AGENTS.md` and `infra/README.md`. All three Workers use
Wrangler Custom Domains, never CNAMEs. Only the API has backend code/bindings;
clients have assets-only configs. Root `deploy` runs the strict Vite+ gate and
updates existing `iam-app` in place and preserves its auth/email/signup bindings.
Wrangler login supplies credentials and account discovery. First migration
requires `deploy:migrate` and maintenance confirmation: after strict verification
it provisions missing resources, installs only the managed Turnstile secret,
applies bookmarked migrations, frees old Gest before API upload, then switches
both static clients. These are never verification side effects. Retirement is
separate and deletes only unused project Workers, never active `iam-app`. Do not add
Pages setup, legacy redirects or rollback compatibility code.

General rules for the whole repository:

- Do not edit `wrangler.jsonc` vars or secrets; never commit `.dev.vars` or
  `.env`.
- Do not add a dependency without saying why in the change description.
- Do not deploy unless the person asked for it.
