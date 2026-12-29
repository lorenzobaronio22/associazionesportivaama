# Project landing pages

The flat Astro client is served by Workers Static Assets at
`https://projects.associazionesportivaama.org`, Worker `ama-projects`. Its
Wrangler config declares a Custom Domain, `dist/` assets and `404-page` fallback;
there is **no backend script, server binding or runtime secret**. Registration,
D1 and the email queue live in `../api/forms/` at the shared API origin.

From the repository root:

```bash
npm ci
npm run dev                        # API + Gest + Astro; Ctrl+C stops them
npm run dev:project                # Astro at http://127.0.0.1:4321
npm run dev:api                    # API at http://127.0.0.1:8787
npm --workspace project run verify # Astro check/build and Worker asset dry-run
```

Vite+ orchestrates the package scripts; Astro still handles dev, checking and
build. Keep the root lockfile and `astro check`. Dev/preview scripts opt out of
Astro's agent-detected background mode so Ctrl+C stops them.

Local forms use the API dev server. Use a separate real development Turnstile
widget allowing 127.0.0.1, with its public key in `.env.development` and its
secret in `api/.dev.vars`. Dummy keys do not pass strict hostname/action checks.
Use 127.0.0.1 consistently and never commit these private configuration files.

`npm run deploy` here delegates to the root verified Vite+ release. It uses the
provisioned production widget's public site key and the exact API origin. All
three Workers use Wrangler-managed Custom Domains, **no CNAMEs or Pages setup**.
The first migration removes only the known old site domain/API route just before
uploading this static Worker. See `../infra/README.md` for maintenance confirmation,
automatic database/queue/widget provisioning and secret installation, and explicit
old project Worker retirement. The backend updates existing `iam-app` in place
with its original auth/email secrets; no manual token/account setup is needed.

The form, thank-you, privacy and 404 pages keep their existing behavior.
`npm run assets:dev` previews built static routing on 127.0.0.1:8789; it is not an
authenticated local integration environment. No legacy API redirects or client
backend code are included.
