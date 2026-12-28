# Cloudflare infrastructure

`cloudflare.json` declares the current API, asset-only clients and production
resources. Wrangler configs own Worker Custom Domains and asset fallbacks.
Never create CNAMEs or reintroduce Pages deployment/legacy proxy/rollback code.
Only the API has application backend code, D1/queue bindings and secrets.
Never rename, recreate, copy or delete the existing management D1.

The root Vite+ release runs strict verification, deploys API first and checks it,
then uploads the static Workers. First migration is an explicitly confirmed
maintenance operation: detach only the exact previous client domains/project
API route immediately before each new client upload. Operational migration
identities live only in `scripts/cloudflare/migration.mjs`, not runtime clients.

Provisioning, remote D1 migrations and old Worker retirement are separate,
explicit commands. Keep all tasks uncached and remote mutations serialized.
Retirement requires confirmation, a matching verified release and checks for
remaining domain, route, queue and service references. Never delete D1, queues,
messages or records. Never copy Worker secrets or put credentials in state
files. Preserve the original auth secret for existing signing keys.

No remote operation runs without the user's confirmation. Inspect partial
failures and interrupted locks before retrying; never blindly retry mutations
or silently force reassignment of an unexpected hostname owner.
