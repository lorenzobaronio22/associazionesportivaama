# Automated migration and deployment

Three Workers, one backend. The source folders do not change:

| Source                         | Cloudflare Worker                        | Production domain                      |
| ------------------------------ | ---------------------------------------- | -------------------------------------- |
| `api/` (npm package `ama-api`) | **Existing `iam-app`, updated in place** | `api.associazionesportivaama.org`      |
| `gest/`                        | `ama-gest`, static React/SPA assets      | `gest.associazionesportivaama.org`     |
| `project/`                     | `ama-projects`, static Astro assets/404  | `projects.associazionesportivaama.org` |

Keeping the backend's internal name preserves its existing secrets. It does
not keep the old mixed frontend/backend architecture. Client Workers have no
application script, backend bindings or secrets. Wrangler Custom Domains manage
DNS/certificates; there is no Pages setup, CNAME creation or legacy API proxy.

## First migration: commands you run

From the repository root, after committing the intended changes and relocated
regenerated Worker types:

```bash
npm ci
npm run cloudflare:login
npm run deploy:plan
npm run infra:inspect
# Schedule a brief maintenance window, then:
npm run deploy:migrate -- --confirm=maintenance-window
npm run deploy:smoke
```

Login opens Cloudflare's normal OAuth consent flow. No manual account-ID or
API-token setup is required. The scripts use supported `wrangler auth token
--json` / `whoami --json` commands privately, never read credential files, and
never log/store their output. They discover the account by the exact existing
management D1 name/ID and pin the same credentials/account for every child CLI.
Multiple or missing matches stop the operation. An explicitly injected account
ID/API token remains optional for CI, not a requirement for local deployment.

Use a Cloudflare user with access to Workers, routes, D1, queues and Turnstile.
If login is old or permissions are insufficient, reauthenticate/review access;
the scripts never silently grant permissions or fall back to a different account.
Do not paste secrets into chat or use command-line secret values. Existing
`CLOUDFLARE_API_TOKEN` environment values take precedence over Wrangler login.

`deploy:plan` is offline. `infra:inspect` only reads metadata and computes a
Workers domain changeset; the changeset POST does not change DNS. It rejects
unknown owners, overlapping routes and conflicting DNS origins, including
CNAMEs, without requiring separate direct DNS API access. These checks remain
necessary: unattended Wrangler can otherwise overwrite domain conflicts.

## What the confirmed migration does

1. **Strict Vite+ verification first.** Runs tests, lint, types, migration checks,
   both static builds and all Worker dry-runs before any remote mutation.
2. **Provision missing resources automatically.** Reuses the existing management
   Worker/D1, creates only missing form D1 and email queues (dead-letter first),
   and creates or reuses the managed production Turnstile widget.
3. **Install the matching Turnstile secret automatically.** Reads the managed
   widget's details and puts only `TURNSTILE_SECRET_KEY` on `iam-app`. The value
   stays in memory; no secret file, argument, log or deployment state contains it.
4. **Bookmark and migrate D1.** Takes Time Travel bookmarks and applies only the
   sealed append-only migrations. No database replacement, auth-key deletion or
   local backup restoration occurs.
5. **Build production clients.** Uses the provisioned public site key and exact
   API origin, checks the outputs and rechecks resource/hostname ownership.
6. **Begin the client maintenance switch.** Detaches only old Gest's Custom
   Domain, updates the existing `iam-app` Worker with API-only code and
   `--keep-vars`, then checks the API. Deploys Gest on its freed domain. Finally,
   removes only the old project site domain/API route, deploys its static Worker,
   and checks both sites. The project site stays on its old Worker until its
   own switch. Short Gest downtime starts before the in-place API upload.
7. **Record the release.** Checks the final domain/resource state and records
   all three active deployment IDs and source/build fingerprints, never secrets.

No dashboard resource creation, copying of old auth/email secrets or manual
Turnstile-key entry is required on the normal path. Missing resources are
created once and then reused by identity/name; conflicts stop rather than being
replaced. A repeated provisioning run may create another Worker version with
the same widget secret; it never rotates the widget key or recreates the widget.

## Resources and preserved authentication

`infra/cloudflare.json` is the reviewed resource contract. Package Wrangler
configs describe the Worker domains and client assets; the small Cloudflare API
layer coordinates inspection/provisioning and the one-time routing changes.
No extra IaC provider/service is needed. `jsonc-parser` reads the JSONC safely.

- **Management D1:** `iam-app`, ID
  `a3ee1931-5d86-43ca-a129-2689e6e94303`. Never recreate, rename, copy or delete it.
- **Form D1:** `projects-form-requests`, separate from management data.
- **Queues:** `projects-form-email-dead`, then `projects-form-email`.
- **Turnstile:** `ama-projects-registration`, managed, production hostname
  `projects.associazionesportivaama.org` only, world region/no pre-clearance when
  created. Development uses a separate widget, not extra production hostnames.
- **Existing backend secrets:** `BETTER_AUTH_SECRET` and `RESEND_API_KEY` must
  already exist on `iam-app`. Preflight checks names only; it never retrieves,
  copies or regenerates either value. Missing values stop before provisioning.
- **Signup policy:** preserve `ALLOWED_EMAILS`, whether currently a secret or
  plaintext variable. It is an authentication allowlist, not a Resend recipient
  restriction. `--keep-vars` preserves existing plaintext bindings; Wrangler
  preserves secrets automatically. Production must not contain `LOCAL_API_ORIGIN`.

The actual form D1 ID is resolved into ignored
`api/.wrangler/production/wrangler.json`; source vars/secrets and local data are
not edited. Main/migration paths are absolute, tsconfig is config-relative,
and Wrangler runs from the generated config directory using the API workspace
CLI. A real form ID already configured in source must agree with the resource.

Users keep their existing account IDs and password hashes. They sign in again
because cookies move to the API host; MCP clients reconnect to
`https://api.associazionesportivaama.org/mcp`. Existing JWKS/encrypted keys and
other authentication data stay intact under the original secret. The local
backup helper's key reset is **not** used for this production migration.

A foreign queue consumer is refused, never overwritten or purged. If production
has unexpected infrastructure beyond this contract, resolve ownership safely;
"automatic missing-resource creation" is not permission to replace resources.

## Optional individual stages

The first migration already runs these stages; they are available for a reviewed
preparation session, not required manual dashboard steps:

```bash
npm run infra:apply    # missing resources + matching Turnstile secret; no app upload
npm run infra:migrate  # strict API gate, bookmarks + append-only remote migrations
```

Neither runs in verification. Normal later deployment does not implicitly apply
remote database migrations or rewrite secrets.

## Validate and retire

After the automatic smoke checks, verify real sign-in/password reset, OAuth
consent, MCP and one permitted Turnstile form submission through asynchronous
email delivery. Sender/CC/Reply-To, duplicate prevention and request retention
remain unchanged. Existing users do not need new passwords.

Only after those checks:

```bash
npm run infra:retire -- --confirm=retire-legacy-workers
```

This irreversible operation removes only unused **`projects-site` and
`projects-api` Worker scripts**, including their old assets/secrets. It requires
an exact verified release and checks domain, account-zone route, queue and
service-binding references. It **never deletes the active `iam-app` Worker**,
management/form D1, queues, messages or records. The one-time legacy identities
are isolated in `scripts/cloudflare/migration.mjs`, not application runtime code.

## Later releases

```bash
npm run deploy
# Same root verified Vite+ release from any package: npm run deploy
```

Runs strict verification and production builds, then in-place API upload/smoke,
then static Worker uploads/smoke. All package deploy commands delegate to the
root, and each internal upload rechecks source/build, the authenticated account
and live resource/domain conflicts. There is no unchecked partial upload command.

## Failures and local verification

An interrupted operation may have created resources, installed the widget secret
or uploaded a Worker already. Inspect before retrying; mutations are not blindly
retried. If an upload fails after old Gest is detached, Gest remains unavailable
until repaired/redeployed. There is no automatic old-architecture rollback.

Progress is in `.verification/deployment/migration.json`. Remote mutations are
serialized by `operation.json`; inspect the recorded PID and remote state before
removing a stale lock. Never remove a live lock, replace a database, purge queues,
reset auth keys or weaken checks to get a deployment through.

`npm run verify:worktree` runs local checks without remote mutations and skips
only generated-types commit presence. It is not a release shortcut. Client
`assets:dev` previews on 8788/8789 test built routing only; keep API CORS strict
and use normal root dev servers for local authentication.

References: [Wrangler auth token](https://developers.cloudflare.com/changelog/post/2025-12-18-wrangler-auth-token/),
[Worker secrets](https://developers.cloudflare.com/workers/configuration/secrets/),
[Turnstile widget API](https://developers.cloudflare.com/api/turnstile/widgets/methods/get/),
[Workers Static Assets](https://developers.cloudflare.com/workers/static-assets/).
