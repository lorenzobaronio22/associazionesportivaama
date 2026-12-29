# Single-database architecture

Three Workers and one database:

| Source                         | Cloudflare Worker | Production domain                      | Runtime                  |
| ------------------------------ | ----------------- | -------------------------------------- | ------------------------ |
| `api/` (npm package `ama-api`) | `ama-api`         | `api.associazionesportivaama.org`      | One backend Worker       |
| `gest/`                        | `ama-gest`        | `gest.associazionesportivaama.org`     | Static React assets only |
| `project/`                     | `ama-projects`    | `projects.associazionesportivaama.org` | Static Astro assets only |

One D1 database named **`ama`** holds both the management/auth tables and the
project `form_requests` table. The API Worker has one `DB` binding. The email
queues are `ama-form-email` and `ama-form-email-dead`; the managed Turnstile
widget is `ama-projects-registration`. All of these fit inside Cloudflare's
free plan at this project's scale. Cloudflare Custom Domains manage DNS and TLS.
There is no Pages setup or CNAME creation.

`infra/cloudflare.json` version 3 is the resource contract. Each app declares
its Worker in a `cloudflare.config.ts`. Deployment passes the real D1 ID to the
API build through `AMA_D1_DATABASE_ID`, and plain variables set in the dashboard
through `AMA_DASHBOARD_VARS` so the upload keeps them. No source file is
rewritten.

## API token

Commands that talk to Cloudflare use `CLOUDFLARE_API_TOKEN` when it is set.
Without it, on macOS outside CI, they create an account-owned token through your
`npx cf auth login` session, keep it in the Keychain
(`ama-cloudflare-api-token`) and reuse it. It expires after 90 days and is
replaced automatically within the last 7. The value is never printed. A Wrangler
session is not used.

To stop using it, delete the Keychain item
(`security delete-generic-password -s ama-cloudflare-api-token`) and the
`ama-deploy …` token under **Manage account > API tokens** in the dashboard.

In CI or on other systems, create a token with:

| Scope   | Permissions                                           |
| ------- | ----------------------------------------------------- |
| Account | Workers Scripts, D1, Queues and Turnstile: **Edit**   |
| Zone    | `associazionesportivaama.org`: Zone **Read**, Workers Routes **Edit** |

The account is discovered from the zone; `CLOUDFLARE_ACCOUNT_ID` is optional.
Never commit or log the token.

## Local checks and development

```bash
npm ci
npm run verify
npm run dev
```

`npm run verify` is offline and never changes Cloudflare resources. It checks
the layout, deployment tooling tests, API tests and both client builds.
Development uses the config's `development` mode, official Turnstile test keys
and a loopback email inbox; production secrets are not required. Never deploy a
`LOCAL_` binding or a development build. See the root
[local verification and snapshot guide](../README.md#local-development).
`npm run db:snapshot` is a read-only export of existing production `ama`;
`npm run db:pull -- --replace` also backs up and replaces **local** D1.
Neither command provisions resources or changes production data.

## First setup

```bash
npx cf auth login   # Once
npm run deploy:plan
npm run infra:inspect
npm run infra:apply
npm run infra:migrate
npm run deploy
npm run deploy:smoke
```

`infra:apply` creates only missing resources: the `ama` database, the two
queues and the Turnstile widget. It preserves existing resources and never
uploads code or applies D1 migrations. `infra:migrate` prints the Time Travel
bookmark, applies committed `api/drizzle/migrations` to remote `ama`, and checks
the migration list.

## Releases

```bash
npm run deploy
npm run deploy:smoke
```

`npm run deploy` runs strict verification and builds first, checks resources and
domains, uploads `ama-api`, installs any missing secrets, checks secrets and the
`DB` binding, smoke-tests the API, uploads each static Worker, smoke-tests the
clients and checks the final inventory. Normal releases never migrate remote
D1; run `npm run infra:migrate` separately when a migration is due.

The API form confirmation email uses logo images from the project site
(`/assets/email-logo-trasformazioni.png`, `email-logo-ama-bianco.png` and
`email-logo-csen.png`). The project site must be deployed with these files
before the API email HTML goes live, otherwise recipients see broken logos.
`npm run deploy` uploads `ama-api` before `ama-projects`, so plan the release
that adds or changes these PNGs so the project site is live first.

## Secrets

`ama-api` needs `BETTER_AUTH_SECRET`, `RESEND_API_KEY`, `TURNSTILE_SECRET_KEY`
and `ALLOWED_EMAILS`. `TURNSTILE_SECRET_KEY` is read from the managed widget in
memory. On first deploy, set values for the other three in the environment.
`npm run deploy` installs missing secrets directly and never logs, prints or
saves values. Never paste secrets into chat, arguments, logs or committed files.

Use `npm run deploy:smoke` to check only the live API and client domains. It
needs no Cloudflare credentials.

## Direct D1 commands

From `api/`:

```bash
npm run db:bookmark        # Print the current Time Travel bookmark
npm run db:migrate:remote  # Verify, bookmark and apply committed migrations
npm run db:backup          # Export production into backups/snapshots/
```

Do not put the real database ID into `api/cloudflare.config.ts`.
`npm run deploy:plan` prints the current resource and deploy commands. Do not
bypass strict verification or force Custom Domain reassignment.

To move `ama-api` back to an earlier version by hand, use
`cf workers versions list --worker ama-api` and
`cf workers deployments create --worker ama-api --help`. This does not undo D1
migrations.
