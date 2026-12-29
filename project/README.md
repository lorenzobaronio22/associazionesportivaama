# Project landing pages

The flat Astro client is served by Workers Static Assets at
`https://projects.associazionesportivaama.org`, Worker `ama-projects`. Its
Wrangler config declares a Custom Domain, `dist/` assets and `404-page` fallback;
there is **no backend script, server binding or runtime secret**. Registration,
the single `ama` database and the email queue live in `../api/forms/` at the
shared API origin.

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
The backend is the `ama-api` Worker using the single `ama` database; its secrets
are installed separately and never copied from another Worker.

The form, thank-you, privacy and 404 pages keep their existing behavior.
`npm run assets:dev` previews built static routing on 127.0.0.1:8789; it is not an
authenticated local integration environment. No legacy API redirects or client
backend code are included.

The form confirmation email built by the API uses
`public/assets/email-logo-trasformazioni.png`, `email-logo-ama-bianco.png` and
`email-logo-csen.png` as absolute URLs on the production project origin. The
project site must be deployed with these files before the API email HTML goes
live, otherwise recipients see broken logos.
