# Worker deployment and first migration

Three independent Workers, one backend:

| Package    | Worker         | Custom Domain                          | Runtime                                  |
| ---------- | -------------- | -------------------------------------- | ---------------------------------------- |
| `api/`     | `ama-api`      | `api.associazionesportivaama.org`      | Hono, auth/MCP, D1, form/email queue     |
| `gest/`    | `ama-gest`     | `gest.associazionesportivaama.org`     | Static React assets, SPA fallback        |
| `project/` | `ama-projects` | `projects.associazionesportivaama.org` | Static Astro assets, `404.html` fallback |

Each package has a `wrangler.jsonc`. The client configs have `assets.directory`
and a Custom Domain, **no `main`, backend bindings or secrets**. Wrangler manages
DNS records and certificates; no CNAMEs or manual DNS creation are used. There
are no Pages projects, Functions, old API redirects or rollback compatibility
layers in this architecture.

`infra/cloudflare.json` declares current resource identities. The small
Cloudflare API layer handles read-only inspection, production Turnstile and
explicit one-time removal of previous routing. All uploads run through Vite+ and
Wrangler. `jsonc-parser` safely reads the Wrangler configs; no additional IaC
service/provider is required.

## Credentials and prerequisites

- Inject `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` into the shell from
  your password manager or CI secrets. Do not put the token in arguments,
  source, snapshots or shell-history assignments. The same explicit account
  and token are used by Wrangler and the API layer; scripts never read/copy
  Wrangler's OAuth credential files.
- Grant scoped account access to Workers Scripts, D1, Queues and Turnstile
  (Edit), and zone access to Zone/DNS (Read) and Workers Routes (Edit). No Pages
  permission or manual DNS write permission is needed. Retirement also needs
  enough read access to inspect references across account zones/Workers/queues;
  missing access stops it rather than guessing.
- Run root `npm ci`. Commit the relocated generated Worker types and the
  intended source changes before a real release. The strict generated-types
  commit guard remains enabled; `verify:worktree` is not a deployment shortcut.
- Review `npm run deploy:plan` / `npm run infra:plan` first. Both are offline.
  `npm run infra:inspect` reads Cloudflare metadata and rejects unrecognized
  owners, CNAMEs, overlapping routes and resource identity drift.

The management database stays **`iam-app`, ID
`a3ee1931-5d86-43ca-a129-2689e6e94303`**. It is never recreated, copied, renamed
or deleted. The form database `projects-form-requests` is reused by name if it
exists; otherwise it is created. Its actual ID is resolved into the ignored
`api/.wrangler/production/wrangler.json`, with absolute source/migration paths
and a config-relative tsconfig (as Wrangler requires). Wrangler is run from that generated config's directory so its tsconfig/bundler
resolution agrees, while the CLI is resolved from the API workspace. Source
vars/secrets and local database state are not modified. A real ID
already in source must agree with the named resource.

Existing CNAMEs at any target hostname block Worker Custom Domains. Inspect and
remove an obsolete external/Pages DNS setup manually if one exists; these
scripts will not overwrite an unrelated origin or create a CNAME to work around
it. The migration below targets the previous Worker architecture in Git.

## Provision and migrate databases

From the repository root:

```bash
npm run infra:inspect
npm run infra:apply
npm run infra:migrate
```

Provisioning creates only missing form D1, the two email queues (dead-letter
first), and a managed Turnstile widget `ama-projects-registration` restricted
to `projects.associazionesportivaama.org`. Static Workers are created by their
first deployment. Only the widget's **public site key** is printed; retrieve its
secret manually in Cloudflare. No secrets are installed or persisted by the
provisioner.

Database migration runs the strict API gate, takes a Time Travel bookmark before
each database, applies only committed append-only migrations, then checks the
remote migration names. It never clears signing keys, copies a local backup
into production, or runs as an implicit part of deployment. Existing accounts,
members, cards and accepted form registrations remain in their databases.

An existing queue consumer owned by another Worker is refused. If production
has older queue infrastructure beyond the Git baseline, review/drain/migrate
it separately; do not silently take it over or purge queued messages.

## Stage API secrets manually

Use interactive prompts, not secret values in arguments:

```bash
npm exec --workspace ama-api -- wrangler secret put BETTER_AUTH_SECRET
npm exec --workspace ama-api -- wrangler secret put ALLOWED_EMAILS
npm exec --workspace ama-api -- wrangler secret put RESEND_API_KEY
npm exec --workspace ama-api -- wrangler secret put TURNSTILE_SECRET_KEY
```

Wrangler may offer to create the first named Worker: confirm **`ama-api` only**.
The new Worker does not automatically inherit old Worker secrets.

**Reuse the previous management Worker's `BETTER_AUTH_SECRET` exactly.** It
protects existing signing keys in the preserved database. Do not generate a
replacement or clear production JWKS. Enter the existing management allowlist,
reuse the sending key for the verified association mail domain, and use the
secret for the new production widget. Never deploy `LOCAL_API_ORIGIN`.

Preflight checks secret names, not their values. The operator must ensure the
correct old auth secret and matching provider/widget credentials were entered.
Nothing copies values from old Workers or stores them in source/state files.

## First production migration

The previous deployment used `iam-app` on the Gest domain, `projects-site` on
the project domain, and the `projects-api` route
`projects.associazionesportivaama.org/api/*`.

A **brief maintenance window is accepted**. After provisioning, migrations and
secrets are ready:

```bash
npm run deploy:migrate -- --confirm=maintenance-window
npm run deploy:smoke
```

The release first verifies all apps through Vite+, including API and both static
Worker deployment dry-runs. It builds the clients with the exact API origin and
the provisioned widget's public site key; explicit conflicting build overrides
are rejected. It checks production migration/secret metadata and static outputs.

Then it deploys and smoke-tests the API **before disturbing either old client**.
For each client in turn, it rechecks ownership, removes only that site's known
previous API route/domain, uploads the new asset-only Worker with Wrangler, and
checks the real Custom Domain. The project API stays in place until its own
site is switched. Wrangler handles the new DNS/certificate directly; there is no
CNAME or API proxy. Unknown owners/routes stop the operation, never a forced
reassignment.

The operation records brief progress metadata in
`.verification/deployment/migration.json`; it is an inspection log, not a
legacy restoration system. If an upload or certificate check fails after the
old domain is detached, that site may be unavailable until you repair/redeploy.
Inspect the log and live routing, then rerun the confirmed migration. Already
switched sites are accepted and old missing routes are skipped. Mutations are
never blindly retried and there is no automatic rollback.

Users reload and sign in again. MCP clients reconnect to
`https://api.associazionesportivaama.org/mcp`. Verify real sign-in/reset/consent,
MCP and a permitted form submission with Turnstile and asynchronous email.
There are no redirects that let cached old clients bypass the new validation.
The sender, CC/Reply-To, duplicate protection and indefinite request storage
remain unchanged.

## Later releases

```bash
npm run deploy
# Equivalent entry from any package: npm run deploy
# With a global Vite+ CLI: vp run deploy
```

The same strict Vite+ gate runs, then API upload/smoke, then static Worker
uploads/smoke. Normal deploy refuses old client domain/route owners: first
migration requires its explicit confirmation. All three package deploy scripts
delegate to the root release, so there is no partial unchecked client deploy.
Internal `deploy:upload` phases require a live root session and matching
source/build fingerprints.

Smoke checks cover API health/origin/public keys/MCP discovery/CORS, Gest deep
links, the project routes and its 404. GET/OPTIONS checks may wait for deployment,
DNS and TLS propagation, but uploads/routing mutations are not retried. A release
receipt records the current source/build, public site key, account/zone and all
three active Worker deployment IDs, never credentials or database contents.

## Retire the old Workers

After verifying real users on the new release:

```bash
npm run infra:retire -- --confirm=retire-legacy-workers
```

This separate, irreversible cleanup removes only unused Worker scripts
`iam-app`, `projects-site` and `projects-api` (including their old Worker secrets
and deployment assets). It requires a matching verified release and checks
Custom Domain, account-zone route, queue-consumer and service-binding references.
If any old Worker is still used or cannot be inspected, it stops.

**It never deletes the `iam-app` D1 database**, form D1, queues, messages or
records, and never touches the three new Workers. Keep the old auth secret in
your secure store before retirement. The one-time operational identities are
isolated in `scripts/cloudflare/migration.mjs`, not browser/backend runtime code.

## Failure recovery and local checks

Remote mutations are serialized by `.verification/deployment/operation.json`.
A clean exit releases the lock. After interruption, inspect its PID and remote
state before removing a stale lock and retrying; never remove a live lock.
Earlier uploads may have succeeded. Do not fix a deployment by replacing a
production database, regenerating auth keys, forcing an unknown domain owner,
purging queues or weakening verification. Code/version rollback is a separate
Cloudflare operation; this workflow does not rebuild the old mixed API/UI stack.

`npm run verify:worktree` checks the local code, infrastructure regression tests,
all three types/builds and Worker dry-runs, without remote resource changes.
`npm --workspace gest run assets:dev` and the corresponding project command
serve built static routing locally on 8788/8789. These production builds target
the real API and are not authenticated local integration tests; do not widen
CORS for them. Use root `npm run dev` on 5173/4321/8787 for normal local testing.

References: [Workers Static Assets](https://developers.cloudflare.com/workers/static-assets/),
[Custom Domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/),
[SPA routing](https://developers.cloudflare.com/workers/static-assets/routing/single-page-application/).
