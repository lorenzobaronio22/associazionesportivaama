# Migration plan: old stack -> single `ama` architecture

## Review of the requested plan

The requested target is correct and simpler:

- one API Worker (`ama-api`);
- two asset-only Workers (`ama-gest`, `ama-projects`);
- one D1 database `ama`, with project registrations in `form_requests`.

Four points of the original plan need a change:

1. **Do not migrate from the old local snapshot by itself.**
   `api/backups/iam-app-2026-12-09.sql` is from 9 December. Any member, card,
   participation, audit or form row created after that date would be lost.
   Take a fresh snapshot from the live `iam-app` and `projects-form-requests`
   databases after stopping writes. Keep the old snapshot only as an extra
   offline check. The migration script accepts both snapshots and verifies all
   row counts and foreign keys locally before anything remote is changed.

2. **Do not delete the old Workers without saving secrets or accepting auth
   reset.** Deleting the old `iam-app` Worker does not delete its D1 database,
   but Cloudflare never returns Worker secret values. Copy the values of
   `BETTER_AUTH_SECRET`, `RESEND_API_KEY` and `ALLOWED_EMAILS` to a safe place
   before deletion, or accept the reset described below. Take the backups
   first: before deleting old Workers, copy secrets and take fresh Time Travel
   bookmarks and exports of both old databases. Deleting the old
   Workers is still the simplest way to free the `gest` subdomain because the
   old Worker owns it. It also removes the old queue consumers before the new
   Worker claims the new queues. Downtime is accepted.

3. **The old project database has data too.** `projects-form-requests` holds
   the public registrations. Moving only `iam-app` would drop them. The script
   imports both dumps into `ama` and verifies `form_requests` along with every
   management/auth table.

4. **A new Worker means new secret bindings.** Wrangler cannot copy secrets
   between Workers. The new deploy installs the managed Turnstile secret from
   the widget, and needs environment values for the other three secrets. If the
   same `BETTER_AUTH_SECRET` is used, existing `jwks` and OAuth rows remain
   valid. If it is rotated, delete only `jwks`, sessions and OAuth token rows in
   `ama` after import and before deploy (commands in step 5; never
   member/account/password rows). Users sign in again and MCP clients reconnect.
   Passwords are hashes and are preserved either way. A local backup check with
   `--dev` clears `jwks` automatically; a production import does not.

## Ordered runbook

Downtime starts at step 1 and lasts until step 6. Before step 1, copy the old
Worker secret values if you will reuse them. Cloudflare cannot show them again.

1. **Stop old writes and free the domains.** `npm run cloudflare:login` then:
   ```bash
   npm run infra:retire-workers -- --confirm=retire-legacy-workers
   ```
   This detaches old Custom Domains/routes and deletes `iam-app`,
   `projects-site` and `projects-api` scripts only. Old databases and queues
   remain untouched. Do this before taking snapshots so no old app can write
   after the snapshot. Copy the old Worker secret values before this step.
   Cloudflare cannot show them again.

2. **Take fresh snapshots of the now-quiet old databases.** Take a Time Travel
   bookmark and export both:
   ```bash
   mkdir -p api/backups
   (cd api && npx wrangler d1 time-travel info iam-app)
   (cd api && npx wrangler d1 export iam-app --remote --output=backups/legacy-iam-app.sql)
   (cd api && npx wrangler d1 time-travel info projects-form-requests)
   (cd api && npx wrangler d1 export projects-form-requests --remote --output=backups/legacy-forms.sql)
   ```
   Verify the dumps are non-empty. Do not edit the old databases directly in
   the dashboard between these snapshots and step 5. Check a dump locally
   before deploy:
   `node api/scripts/restore-backup-local.mjs api/backups/legacy-iam-app.sql`.
   It prints every table count and checks the foreign keys in a local `.sqlite`
   copy. It does not touch production. A local `.sql` dump is not a production
   restore path. Use Time Travel for production restore.

3. **Prepare and locally verify the import.** Offline:
   ```bash
   npm run infra:prepare-data -- \
     --iam api/backups/legacy-iam-app.sql \
     --forms api/backups/legacy-forms.sql
   ```
   It checks the two dump shapes, keeps only `INSERT` rows, removes
   `d1_migrations`/schema statements, rejects unknown tables or statements,
   orders tables for foreign keys, adds the `form_requests` rows, resets
   pending email enqueue markers so the new queue re-delivers them with the
   same idempotency key, applies all committed migrations in memory and checks
   row counts and `PRAGMA foreign_key_check`. Output and manifest stay under
   ignored `.verification/deployment/data-migration/`.

4. **Provision the new resources.**
   ```bash
   npm run infra:inspect
   npm run infra:apply
   ```
   Creates `ama`, `ama-form-email`, `ama-form-email-dead` and the managed
   Turnstile widget only if missing. Nothing old is recreated.

5. **Take a Time Travel backup and apply migrations, then import into `ama`.**
   ```bash
   npm run infra:migrate
   npm run infra:import-data
   ```
   `infra:migrate` prints the Time Travel bookmark before it applies the
   schema. Save that bookmark. If the import fails, use:
   `npx wrangler d1 time-travel restore ama --bookmark=<BOOKMARK> --config ./.wrangler/production/wrangler.json`
   from `api/`. That restores `ama` only and does not restore old databases. Fix the cause
   before you retry the import. Run `npm run infra:inspect` before retry.
   `infra:import-data` refuses if a legacy Worker or route is active. Then it
   compares
   every snapshot row count with the live old databases, so a stale snapshot
   stops before import. Applies the single migration history (0000-0008,
   including `form_requests`), imports the prepared SQL, verifies every table
   count and foreign keys through D1, and writes the ignored receipt
   `.verification/deployment/data-migration.json` (including the old DB IDs).
   Do not continue if any count differs.

   If you do not have the old `BETTER_AUTH_SECRET`, generate a new one with
   `openssl rand -base64 32`. After `infra:import-data` and before step 6, clear
   the old auth material in `ama` (never delete `user` or `account`):
   ```bash
   (cd api && npx wrangler d1 execute ama --remote --yes --command "DELETE FROM jwks;" --config ./.wrangler/production/wrangler.json)
   (cd api && npx wrangler d1 execute ama --remote --yes --command "DELETE FROM session;" --config ./.wrangler/production/wrangler.json)
   (cd api && npx wrangler d1 execute ama --remote --yes --command "DELETE FROM oauth_refresh_token;" --config ./.wrangler/production/wrangler.json)
   (cd api && npx wrangler d1 execute ama --remote --yes --command "DELETE FROM oauth_access_token;" --config ./.wrangler/production/wrangler.json)
   ```
   Keep `api/wrangler.jsonc` unchanged with
   `"database_id": "REPLACE_WITH_AMA_DATABASE_ID"`. The scripts write the real
   ID into ignored `api/.wrangler/production/wrangler.json`. Every direct
   Wrangler command for `ama` must use
   `--config ./.wrangler/production/wrangler.json` from `api/`; do not put the
   real ID into `api/wrangler.jsonc`.
   Better Auth makes a new key pair on demand. Existing passwords keep working.
   Users sign in again and MCP clients reconnect. Never delete `user` or
   `account`.

6. **Deploy the new Workers.** Export the three secret values in your shell
   (or secret manager; never commit them):
   ```bash
   export BETTER_AUTH_SECRET='...'
   export RESEND_API_KEY='...'
   export ALLOWED_EMAILS='...'
   npm run deploy
   npm run deploy:smoke
   ```
   The script verifies, builds, uploads `ama-api`, installs missing secrets
   (including the widget Turnstile secret from Cloudflare), smoke-tests the
   API, then uploads `ama-gest` and `ama-projects` and smoke-tests them.

7. **Verify real flows, then delete old data.**
   Check sign-in, password reset email, OAuth/MCP consent, and one permitted
   form submission with email delivery. Then:
   ```bash
   npm run infra:retire-data -- --confirm=delete-legacy-data
   ```
   This deletes only the legacy D1 databases and legacy queues. Before any
   delete it checks: the verified receipt matches the current account, `ama`
   and old database IDs; the three new Workers exist; no legacy Worker, route
   or domain exists; no legacy queue has a consumer; and every preserved data
   table in `ama` still has at least the row count from the receipt. Preserved
   tables are `user`, `members`, `services`, `card_numerators`, `account`,
   `member_cards`, `editions`, `edition_links`, `participations`, `audit_log`
   and `form_requests`. Auth and session rows may change after deploy.
   The `ama` database, its queues and the widget are kept.

## Data safety rules

- Never restore a local backup over production.
- Never delete `iam-app` or `projects-form-requests` before step 7 and before
  checking the verified receipt.
- The old local snapshot can be used as a dry run of `infra:prepare-data`, but
  not as the production source unless production confirms no later writes.
- The old queue messages are retired with the old queues; pending rows in
  `form_requests` are re-enqueued by the new Worker's scheduled recovery.

## Rollback

After step 1 the old API is gone (accepted downtime) and old data is untouched.
If deployment fails later, fix and rerun; do not delete old databases until
step 7. There is no automatic rollback layer.
