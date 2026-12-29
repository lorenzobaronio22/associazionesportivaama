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
npm run verify:local      # With dev running: exercise live local feature flows
npm run verify            # Full offline gate
npm run build             # API first, then the two static clients
npm run typecheck         # Typecheck all three apps
npm run lint              # Shared type-aware lint and import/React rules
```

| Server       | Local URL               |
| ------------ | ----------------------- |
| API          | `http://127.0.0.1:8787` |
| Gest         | `http://127.0.0.1:5173` |
| Project site | `http://127.0.0.1:4321` |
| Email inbox  | `http://127.0.0.1:8790` |

Use `127.0.0.1` consistently; mixing it with `localhost` breaks same-site
cookies. To run just one server, use `npm run dev:api`, `npm run dev:gest`, or
`npm run dev:project`. Package commands still work, for example
`npm --workspace gest run verify` or `cd api && npm run dev`.
Development needs no production secrets. The API launcher applies **local**
migrations, generates a stable local-only auth secret under ignored
`api/.cloudflare/local/`, and starts a loopback-only email inbox. It deliberately
does not load existing `api/.dev.vars`, `.env` files or process secrets as Worker
bindings. Existing private files are not changed. The API runs in Vite with
`api/cloudflare.config.ts` in `development` mode, keeping the local database and
queues in `api/.cloudflare/state`. The root launcher refuses occupied ports
before starting anything; Astro and Gest also refuse to silently switch ports.

Local data created before the move from Wrangler in `api/.wrangler/` is copied
to `api/.cloudflare/` on the first dev, restore or local migration run. The old
folder is left untouched; delete it once you no longer need it.

The project widget and API use Cloudflare's official, always-pass **test keys**
in development. Siteverify is still called (Internet access is required).
Only the explicit local runtime accepts the dummy response's `example.com`
hostname and absent action. Production retains exact hostname/action checks.
Development intentionally ignores a `PUBLIC_TURNSTILE_SITE_KEY` in a private
environment file; production builds still require the real public key.

Both form confirmation emails (including CC, reply-to, HTML and text) and
password-reset emails go to the inbox, **never Resend**, even when a real key is
present in your shell. Open the inbox and click **Refresh** to inspect them;
HTML previews disable scripts/forms and embed logos from local project
files, so newly changed assets can be checked before deployment. Captured
payloads retain the production asset URLs. Reset links in the text work locally.
Messages are in memory, capped at 100, and disappear when the API stops.
Use a fresh synthetic registration address for each test: duplicate
registrations intentionally do not send another email.

`npm run verify:local` requires all three dev servers and the inbox. It creates
tagged synthetic users/records **only locally**, archives its business records,
and verifies auth/cookies, member/card CRUD, available card numerators,
services/editions/links, participation/VAT, archive/restore, audit, MCP discovery,
OAuth registration/login/consent/PKCE exchange, MCP reads/writes, project form
consent/duplicates, queued email capture and persisted delivery status, password
reset/session revocation, and the cron trigger. Existing copied records and
active numerators are not edited. When every numerator type is already in use,
its write cases remain covered by the offline SQLite tests instead.
The ordinary `npm run verify` remains offline and does not migrate local dev D1.

Cron does not run on a wall-clock schedule locally. Trigger outbox recovery
explicitly (the handler only selects sufficiently old, unqueued pending
requests):

```bash
curl 'http://127.0.0.1:8787/cdn-cgi/local/scheduled?cron=*/5+*+*+*+*'
```

### Production data snapshots

Stop the API first and sign in once with `npx cf auth login` (see
[API token](infra/README.md#api-token)), then:

```bash
npm run db:pull -- --replace
# Read-only production export + validation + backup of current local D1 + restore

# Or keep export and restore separate:
npm run db:snapshot
npm run db:restore -- api/backups/snapshots/<timestamp>/ama.sql --replace
npm run dev
npm run verify:local
```

The command discovers the existing `ama` database with that token; it
does not provision, migrate, deploy or write production data. Each export has
a unique private directory under ignored `api/backups/snapshots/`, plus a
manifest with a SHA-256 checksum, export time, checkout commit and table counts.
These are **sensitive, unredacted production data**, not fixtures: do not
commit, upload or share them. Keep them on a protected local disk and remove
snapshots you no longer need. The manifest commit identifies the exporter's
checkout, not necessarily the deployed production version.

Restore checks the manifest (when present), SQLite integrity, foreign keys and
migration compatibility. It builds and migrates a disposable copy before
replacing local D1, refuses a running API, and saves the previous database as
`before-restore-<timestamp>/ama.sqlite`. That backup can be restored with the
same `db:restore ... --replace` command. Old standalone SQL exports are also
accepted after structural validation, with an explicit missing-manifest warning.
When several local database files exist, the one behind the configured
binding is identified; unrelated old databases are left intact.
Dev and restore hold a shared operation lock to prevent concurrent replacement.
If a command was forcibly killed, inspect `api/.cloudflare/local-data.lock`;
only after confirming its recorded PID is no longer running, remove that exact
stale lock file and retry. Normal Ctrl+C releases it automatically.

Business data, users/password hashes, audit and form/outbox records are
preserved. Only the **local copy's** sessions, password-reset tokens, OAuth
registrations/tokens/consents and encrypted signing keys are cleared; provider
tokens in accounts are nulled. Production auth secrets are never copied.
Sign in again with an existing password, create a local account, or reset an
existing user's password through the local inbox. Historical pending outbox
records stay intact; if explicitly recovered, their mail is captured locally.
Cloudflare queue messages/rate-limit state are not part of a D1 snapshot.

### What local verification cannot prove

Test keys prove form integration, not real bot detection or a real widget's
hostname/action configuration. Those need a separate development/staging widget,
matching key pair and allowed hostname. Inbox capture proves email generation,
queue handling and storage, not Resend delivery, sender-domain DNS, spam
placement or receipt by a mailbox. Those require an explicitly approved live
test with a verified sender and controlled recipients, including the form's CC.
Local queue/cron/rate-limit emulation does not prove Cloudflare's hosted
scheduling/retries. Hosted MCP clients cannot reach `127.0.0.1`; local protocol
tests work, but hosted-client interoperability requires a reachable, separately
configured environment. The external Google registration/payment form and
manual membership/payment processing are not implemented by this repository.

The root gate checks workspace/toolchain layout and tooling regressions, then
runs the API's full offline test, migration, lint, type and Worker dry-run gate,
followed by both client gates. No gate deploys or touches remote D1. Binding
types are generated into ignored `api/.cloudflare/types` when needed; nothing
generated is committed.

## Shared tooling

Vite+ runs the existing package scripts. Gest uses its Vite dev/build/preview
commands; the project site keeps Astro and `astro check`; the API builds and
runs with `@cloudflare/vite-plugin`. Cloudflare operations use the `cf` CLI
with a `cloudflare.config.ts` in each app. Use `vp run dev` / `vp run build` for
package scripts, not bare `vp dev` / `vp build` for Astro or the Worker. When no global `vp` is installed,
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
the Vite+ core version. Better Auth packages use exact versions and no
overrides, so they can be updated together, and a scoped Astro override keeps
its required tsconfig parser separate from Drizzle's older parser. Update the
Vite core alias and Vitest pin together with Vite+; the layout gate checks they
match its bundle.

## Dependency updates and security

CI (`.github/workflows/ci.yml`) runs the root gate on pull requests and `main`,
and rejects pull requests that add high-severity vulnerable dependencies. It
never deploys and needs no secrets. In a fresh clone, run
`npm --workspace ama-api run types` once before `npm run verify`.

Dependabot (`.github/dependabot.yml`) opens npm pull requests on Mondays and
GitHub Actions pull requests monthly. Version updates wait 7 days after a
release (14 for majors); security updates do not wait. Review in this order:

1. Security updates, and the `auth` group (all Better Auth packages).
2. `backend-runtime`: production request and data handling.
3. `tooling` and `vite-plus`: build, test and deploy tools.
4. `frontend` and `other`: check the UI before merging.

A `vite-plus` pull request fails until you set the `vite` alias (root override
and `gest/package.json`) and the `vitest` override to its bundled versions.
Merging does not deploy: run `npm run deploy` when you are ready.

Report vulnerabilities as described in [SECURITY.md](SECURITY.md).

## Deployment

All three packages use Cloudflare-managed **Worker Custom Domains**, without
CNAME records or manual DNS creation. `api/` is the only backend and deploys as
`ama-api`; `gest/` deploys as `ama-gest`; `project/` deploys as `ama-projects`.
Both clients are script-free static assets with no backend bindings or runtime
secrets. Gest uses the SPA fallback; the project site uses its static `404.html`.
The single D1 database is `ama`; `form_requests` is a table inside it.

`npm run deploy` from the root or either client delegates to the same verified
Vite+ release: strict checks, build, API upload/smoke, then static Worker
uploads/smoke. New Worker secrets are installed from environment values for
`BETTER_AUTH_SECRET`, `RESEND_API_KEY` and `ALLOWED_EMAILS`, plus the managed
Turnstile secret from Cloudflare; values are never logged or stored. Normal
deployment never implicitly migrates remote D1.

```bash
npx cf auth login         # Once; on macOS the API token is then automatic
npm run deploy:plan        # Offline plan; no Cloudflare changes
npm run infra:inspect      # Read-only resource/ownership checks
npm run infra:apply        # Create missing ama DB, queues, Turnstile
npm run infra:migrate      # Apply committed D1 migrations and verify names
npm run deploy             # Build and deploy all three Workers
npm run deploy:smoke       # Read-only production checks; no login needed
```

`infra:apply` creates only missing resources and preserves existing ones.
`infra:migrate` applies committed `api/drizzle/migrations` to remote `ama`.
Nothing deploys or migrates remote D1 during installation, development or
verification.
