# Cloudflare infrastructure

`cloudflare.json` version 2 declares the single API Worker `ama-api`, two
asset-only static Workers (`ama-gest`, `ama-projects`), one D1 database `ama`
and the managed Turnstile widget. Form requests live in `form_requests` in
`ama`; there is no second database. Queues are `ama-form-email` and
`ama-form-email-dead`. All resources fit the Workers Free plan at this scale.

Use Wrangler login/auth metadata commands, capturing output privately in memory.
Never read credential files, print/save tokens or secret values, or assume the
first account. Discover the active zone account and pin it for all CLIs.
Explicit CI credentials remain optional. Never force Custom Domain reassignment
or remove DNS-conflict guards.

The source `api/wrangler.jsonc` uses a placeholder D1 ID; deployment resolves the
real `ama` ID into ignored `api/.wrangler/production/wrangler.json`. Never edit
source vars/secrets or commit `.dev.vars`/`.env`. A new Worker needs environment
values for `BETTER_AUTH_SECRET`, `RESEND_API_KEY` and `ALLOWED_EMAILS`; IaC
installs the managed Turnstile secret from Cloudflare in memory. Never log,
store or pass secret values as arguments.

Strict verification must pass before remote mutation. Normal releases never
migrate remote D1 implicitly. Legacy cleanup is separate and explicitly
confirmed: `infra:retire-workers` deletes only old `iam-app`, `projects-site`
and `projects-api` Workers and frees their domains; `infra:retire-data` deletes
old D1/queues only after a verified data migration receipt and never deletes
`ama`. No Pages, CNAMEs, legacy redirects or rollback layers. Do not add a
dependency without a reason. No remote operation, commit, push or deployment
without the user's authorization.
