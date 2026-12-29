# Cloudflare infrastructure

`cloudflare.json` version 3 declares the single API Worker `ama-api`, two
asset-only static Workers (`ama-gest`, `ama-projects`), one D1 database `ama`
and the managed Turnstile widget. Form requests live in `form_requests` in
`ama`; there is no second database. Queues are `ama-form-email` and
`ama-form-email-dead`. All resources fit the Workers Free plan at this scale.

Cloudflare access uses `CLOUDFLARE_API_TOKEN`, or on macOS a least-privilege
token that `scripts/cloudflare/token.mjs` issues through the `cf` login and keeps
in the Keychain, for both the REST calls and the `cf` CLI. Never read credential
files, print/save tokens elsewhere or secret values, widen the token permissions
without asking, or assume the first account. Discover
the active zone account and pin it for all CLIs. Never force Custom Domain
reassignment or remove DNS-conflict guards.

`api/cloudflare.config.ts` has no production database ID; deployment resolves
the real `ama` ID and passes it as `AMA_D1_DATABASE_ID`. Never change
`LOCAL_DATABASE_ID` (it names the local database file), edit vars/secrets or
commit `.dev.vars`/`.env`. A new Worker needs environment values for
`BETTER_AUTH_SECRET`, `RESEND_API_KEY` and `ALLOWED_EMAILS`; IaC installs the
managed Turnstile secret from Cloudflare in memory. Never log, store or pass
secret values as arguments.

Strict verification must pass before remote mutation. Normal releases never
migrate remote D1 implicitly; use `npm run infra:migrate` explicitly. No Pages,
CNAMEs, legacy redirects or rollback layers. Do not add a dependency without a
reason. No remote operation, commit, push or deployment without the user's
authorization.
