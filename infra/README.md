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
free plan at this project's scale. Wrangler Custom Domains manage DNS and TLS.
There is no Pages setup or CNAME creation.

`infra/cloudflare.json` version 3 is the resource contract. The source Wrangler
config uses the placeholder `REPLACE_WITH_AMA_DATABASE_ID`; deployment resolves
the real D1 ID into ignored `api/.wrangler/production/wrangler.json`. The source
config is never rewritten.

## Local checks and development

```bash
npm ci
npm run verify
npm run dev
```

`npm run verify` is offline and never changes Cloudflare resources. It checks
the layout, deployment tooling tests, API tests and both client builds.
Development uses an isolated local config, official Turnstile test keys and a
loopback email inbox; production secrets are not required. Never deploy a
`LOCAL_` binding or the generated local config. See the root
[local verification and snapshot guide](../README.md#local-development).
`npm run db:snapshot` is a read-only export of existing production `ama`;
`npm run db:pull -- --replace` also backs up and replaces **local** D1.
Neither command provisions resources or changes production data.

## First setup

```bash
npm run cloudflare:login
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

Direct Wrangler commands for `ama` must use the generated production config
from `api/`:

```bash
cd api
wrangler d1 time-travel info ama --config ./.wrangler/production/wrangler.json
wrangler d1 migrations apply ama --remote --config ./.wrangler/production/wrangler.json
wrangler d1 export ama --remote --config ./.wrangler/production/wrangler.json --output=backups/ama.sql
```

Do not put the real database ID into `api/wrangler.jsonc`. `npm run deploy:plan`
prints the current resource and deploy commands. Do not bypass strict
verification or force Custom Domain reassignment.
