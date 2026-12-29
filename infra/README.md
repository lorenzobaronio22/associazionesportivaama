# Single-database architecture

Three Workers and one database:

| Source                         | Cloudflare Worker | Production domain                      | Runtime                                  |
| ------------------------------ | ----------------- | -------------------------------------- | ---------------------------------------- |
| `api/` (npm package `ama-api`) | `ama-api`         | `api.associazionesportivaama.org`      | One backend Worker                       |
| `gest/`                        | `ama-gest`        | `gest.associazionesportivaama.org`     | Static React assets only                 |
| `project/`                     | `ama-projects`    | `projects.associazionesportivaama.org` | Static Astro assets only                 |

One D1 database named **`ama`** holds both the management/auth tables and the
project `form_requests` table. The API Worker has one `DB` binding. The email
queues are `ama-form-email` and `ama-form-email-dead`; the managed Turnstile
widget is `ama-projects-registration`. All of these fit inside Cloudflare's
free plan at this project's scale. Wrangler Custom Domains manage DNS and TLS.
There is no Pages setup, CNAME creation or legacy API proxy.

`infra/cloudflare.json` version 2 is the reviewed resource contract. The source
Wrangler config uses a placeholder ID for `ama`; deployment resolves the real
D1 ID into ignored `api/.wrangler/production/wrangler.json`. The source config
is never rewritten.

## First setup and cutover from the old stack

The complete, challenged migration plan is in [`MIGRATION.md`](MIGRATION.md).
The short sequence is:

```bash
npm ci
npm run cloudflare:login
npm run deploy:plan
npm run infra:inspect

# 1. Stop old writes and free the subdomains: delete only the legacy Workers.
npm run infra:retire-workers -- --confirm=retire-legacy-workers

# 2. Take fresh snapshots of the two old databases now that no old app can write.
#    (See MIGRATION.md for the export commands.)

# 3. Prepare the imported rows locally (offline, verified in memory).
npm run infra:prepare-data -- --iam <iam-app-dump.sql> --forms <forms-dump.sql>

# 4. Create ama, the new queues and the managed Turnstile widget.
npm run infra:apply

# 5. Apply migrations, import the prepared rows and verify every row count.
npm run infra:import-data

# 6. Deploy the new Workers. Provide values for new Worker secrets in the
#    environment: BETTER_AUTH_SECRET, RESEND_API_KEY, ALLOWED_EMAILS.
#    Values are installed directly and never logged or saved.
npm run deploy
npm run deploy:smoke

# 7. Verify real sign-in, MCP and one form email, then delete old data.
npm run infra:retire-data -- --confirm=delete-legacy-data
```

`infra:retire-workers` removes the old `iam-app`, `projects-site` and
`projects-api` Workers, their Custom Domains and zone routes. It keeps the old
D1 databases, queues and messages. This step is needed before deployment if a
legacy Worker still owns `gest.associazionesportivaama.org`,
`projects.associazionesportivaama.org` or the API host. Downtime is expected.

`infra:retire-data` deletes only the legacy D1 databases (`iam-app`,
`projects-form-requests`) and legacy queues. It requires a verified data
migration receipt, all three new Workers deployed and no remaining legacy
routing. It never deletes `ama` or its queues.

## Secrets and authentication

`ama-api` needs `BETTER_AUTH_SECRET`, `RESEND_API_KEY`, `TURNSTILE_SECRET_KEY`
and `ALLOWED_EMAILS` (installed as secrets). `TURNSTILE_SECRET_KEY` is read from
the managed widget by IaC and installed in memory. The other three come from
the environment on first deploy because a new Worker cannot inherit old
Worker secrets. Never paste them into chat, arguments, logs or committed files.

Use the same `BETTER_AUTH_SECRET` as the old stack to keep `jwks` and OAuth rows
decryptable. If it is unavailable, rotating it is acceptable only with the
plan in `MIGRATION.md`: sessions, OAuth tokens and the old `jwks` rows are
discarded, users sign in again, and member/password data is kept.

## Later releases

```bash
npm run deploy
npm run deploy:smoke
```

`npm run deploy` runs strict verification and builds first, checks resources and
domains, uploads the API Worker, installs any missing secrets, smoke-tests it,
then uploads both static Workers and smoke-tests them. Normal releases never
migrate remote D1 implicitly.

## Failures and local checks

Remote mutations are serialized by `.verification/deployment/operation.json`.
Inspect an interrupted operation before retrying. Do not force domain
reassignment or bypass strict verification. `npm run verify` is offline and
never changes Cloudflare resources.
