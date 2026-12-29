# Associazione Sportiva AMA

One API Worker, one D1 database and two independent Workers Static Assets
clients:

| Package    | Responsibility                                              | Production host                        |
| ---------- | ----------------------------------------------------------- | -------------------------------------- |
| `api/`     | Gest REST, Better Auth, MCP, project forms, D1 `ama`, queue | `api.associazionesportivaama.org`      |
| `gest/`    | React management client                                     | `gest.associazionesportivaama.org`     |
| `project/` | Astro landing pages and form client                         | `projects.associazionesportivaama.org` |

The single D1 database is `ama`. Project registrations live in the
`form_requests` table of the same database.

## Local development

The three apps are npm workspaces with one root `package-lock.json`. Install
once and run commands from the repository root. Use Node 22.23.4+, 24.11+, or
26+ within the ranges in `package.json`, and npm 11.21.3. Vite+ is pinned locally;
no global Vite+ installation is required.

```bash
npm ci                    # Install all workspace dependencies
npm run dev               # Start API, Gest and Astro together; Ctrl+C stops them
npm run verify:worktree   # Full checks while generated types are uncommitted
npm run verify            # Strict gate, including generated-types commit presence
npm run build             # API first, then the two static clients
npm run typecheck         # Typecheck all three apps
npm run lint              # Shared type-aware lint and import/React rules
```

| Server       | Local URL               |
| ------------ | ----------------------- |
| API          | `http://127.0.0.1:8787` |
| Gest         | `http://127.0.0.1:5173` |
| Project site | `http://127.0.0.1:4321` |

Use `127.0.0.1` consistently; mixing it with `localhost` breaks same-site
cookies. To run just one server, use `npm run dev:api`, `npm run dev:gest`, or
`npm run dev:project`. Package commands still work, for example
`npm --workspace gest run verify` or `cd api && npm run dev`.
Local configuration remains in the existing gitignored `api/.dev.vars` and
`project/.env.development`; installation and verification do not create,
copy, or modify secrets, and do not migrate your local development database.
See the package READMEs for the Turnstile and email precautions.

The root gate checks workspace/toolchain layout and tooling regressions, then
runs the API's full offline test, migration, lint, type and Worker dry-run gate,
followed by both client gates. No gate deploys or touches remote D1.
`verify:worktree` skips only the generated-types commit-presence guard; strict
`verify` must pass after the generated type file is committed.

## Shared tooling

Vite+ runs the existing package scripts. Gest uses its Vite dev/build/preview
commands; the project site keeps Astro and `astro check`; the API keeps
Wrangler. Use `vp run dev` / `vp run build` for package scripts, not bare
`vp dev` / `vp build` for Astro or the Worker. When no global `vp` is installed,
use the npm commands above or `npm exec -- vp run <task>`.

The root `vite.config.ts` owns lint, optional formatting and runner settings.
Oxlint checks explicit `any`, unused variables and floating promises with type
information. Its JavaScript plugins preserve the existing React Hooks rules
and exact import restrictions. `tooling/import-boundaries.mjs` reuses ESLint's
import rule because native Oxlint regexes cannot express the browser allowlist
lookahead. ESLint is a pinned compatibility dependency, not a second lint CLI.
TypeScript still performs the existing checks; Gest uses incremental checking
without library declaration/portability checks because it emits only a static
app, not a shared declaration package. `npm run format` and
`npm run format:check` are optional; no repository-wide reformat was applied,
and formatting is not a replacement for `verify`.

Task caching is disabled throughout: checks that read Git/D1, dev servers,
deployments and repairs must really run. API-first root build ordering records
Gest's existing pure-rule imports without turning the Worker into a browser
library. Existing app dependency versions are preserved; Vite now resolves to
the Vite+ core version. Better Auth overrides keep its shared core/plugins at
the existing version, and a scoped Astro override keeps its required tsconfig
parser separate from Drizzle's older parser. Update the Vite core alias and
Vitest pin together with Vite+; the layout gate checks they match its bundle.

## Deployment

All three packages use Wrangler-managed **Worker Custom Domains**, without
CNAME records or manual DNS creation. `api/` is the only backend and deploys as
`ama-api`; `gest/` deploys as `ama-gest`; `project/` deploys as `ama-projects`.
Both clients are script-free static assets with no backend bindings or runtime
secrets. Gest uses the SPA fallback; the project site uses its static `404.html`.
The single D1 database is `ama`; `form_requests` is a table inside it.

`npm run deploy` from the root or either client delegates to the same verified
Vite+ release: strict checks and all three dry-runs, API upload/smoke, then static
Worker uploads/smoke. New Worker secrets are installed from environment values
for `BETTER_AUTH_SECRET`, `RESEND_API_KEY` and `ALLOWED_EMAILS`, plus the managed
Turnstile secret from Cloudflare; values are never logged or stored. Normal
deployment never implicitly migrates remote D1.

```bash
npm run cloudflare:login   # Wrangler OAuth; no manual API token/account ID
npm run deploy:plan        # Offline plan; no Cloudflare changes
npm run infra:inspect      # Read-only resource/ownership checks
npm run infra:apply        # Create missing ama DB, queues, Turnstile
npm run infra:prepare-data -- --iam <iam-app.sql> --forms <forms.sql>
npm run infra:import-data  # Apply migrations, import, verify counts
npm run deploy             # Build and deploy all three Workers
npm run deploy:smoke       # Read-only production checks
```

The old stack (`iam-app`, `projects-site`, `projects-api` Workers and the
`iam-app` / `projects-form-requests` databases) is migrated following
**`infra/MIGRATION.md`**. Old Workers can be retired first to free the domains;
old databases are deleted only after the verified data migration receipt and the
new release smoke checks. The single `ama` database and its queues are never
deleted by legacy cleanup. Nothing deploys, migrates remote D1 or retires
resources during installation, development or verification.
