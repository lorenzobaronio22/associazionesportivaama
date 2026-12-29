# Shared API Worker

One Cloudflare Worker at `api.associazionesportivaama.org`:

- `src/index.ts`: origin allowlist, routing, queue/cron dispatch.
- `worker/`: Gest REST, Better Auth and MCP, with its existing domain rules.
- `forms/src/`: public project form and queue consumer. Form requests use their own D1 binding.

Install workspace dependencies from the root with `npm ci`; package commands
still run from `api/`. `npm run verify` is the offline merge gate. Root
`npm run dev` starts all servers. Type-aware lint and import zones live in the
root `vite.config.ts`; Vite+ runs tests, while Wrangler still runs the Worker.
Resolve installed CLIs through `../scripts/local-bin.mjs` in node scripts,
never hardcode package-local node_modules paths or fetch binaries with npx. Keep Gest
migrations in `drizzle/migrations` append-only and seal every new migration.
The existing management D1 resource remains named `iam-app`; do not rename or
replace its database ID during client-folder changes.
Keep the form migrations in `forms/migrations`; never edit an applied migration.
Deployment is the root verified Vite+ workflow. The clients are asset-only
Workers, not part of this API bundle. Read `../infra/README.md`; never bind static
assets here, create CNAMEs, copy secrets or clear production auth keys. The
management D1 ID and old auth secret must be preserved through first migration.
The Cloudflare Worker remains `iam-app` (npm package `ama-api`); update it in
place with `--keep-vars`, never recreate it. Confirmed first migration includes
automatic missing-resource provisioning and matching Turnstile secret installation.
Only old project Workers may be retired; no manual auth secret transfer or key reset.

After editing Worker bindings, run `npm run types` and commit the generated
`worker-configuration.d.ts` alongside the config change. Do not edit generated
files by hand. Backend tests live beside their code and must run in Vitest.

Never log request bodies, tokens or email addresses. Never commit `.dev.vars`
or other secrets. Do not edit `wrangler.jsonc` vars or secrets. Do not add a
dependency without giving a reason. Do not commit, push or deploy unless asked.
