# Cloudflare infrastructure

`cloudflare.json` declares the existing API Worker `iam-app`, asset-only clients
and production resources. The API npm package remains `ama-api`. Never recreate,
rename or delete active `iam-app` or its management D1. Update the backend in
place, preserve auth/Resend secrets and `ALLOWED_EMAILS` via `--keep-vars`, and
never clear production signing keys or restore a local backup over production.

Use supported Wrangler login/auth metadata commands, capturing their output
privately in process memory. Never read credential files, print/save tokens or
secret values, or assume the first account. Discover by the preserved D1 identity
and pin one authenticated account for all CLIs. Explicit CI credentials remain
optional. Use Workers domain changesets to reject DNS/ownership conflicts;
never force reassignment or remove these guards for unattended deployment.

Root Vite+ first migration requires maintenance confirmation. Strict verification
must pass before remote mutation. IaC creates/reuses form D1, queues and managed
Turnstile, and installs only that widget's matching secret directly, never via
secret files/arguments/logs. Existing auth/email secrets are never retrieved or
copied. Apply bookmarked append-only migrations, build production clients,
free only old Gest's domain before the in-place API upload, check API, then
upload Gest and switch the project site. Normal releases never implicitly
migrate databases. Do not add Pages, CNAMEs, legacy redirects or rollback layers.

Remote mutations stay serialized and uncached. Inspect partial failures/locks
before retrying; no blind mutation retries. Old Worker retirement is separately
confirmed and reference/receipt checked: only projects-site/projects-api,
never active iam-app, D1, queues, messages or data. No remote operation, commit,
push or deployment without the user's authorization.
