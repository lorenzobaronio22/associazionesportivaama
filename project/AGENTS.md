# Project client (Workers Static Assets)

Astro sources are flat under this folder. Static assets deploy as `ama-projects`
on `projects.associazionesportivaama.org`, using a Wrangler Custom Domain and
`404-page` fallback. There is no Worker application script, server binding,
Pages Function or runtime secret in this client. Its form API, D1 and email
queue live in `../api/forms/`; read `../api/AGENTS.md` for backend changes.

Install once with root `npm ci`. `npm run verify` here runs Astro typecheck,
static build and Wrangler asset deployment dry-run. Root `npm run dev` starts
all servers through Vite+. Keep Astro/astro check, the root lockfile and the
dev/preview foreground opt-outs; do not substitute bare Vite commands.

Production API is `api.associazionesportivaama.org`. Local site/API use
127.0.0.1:4321 and 127.0.0.1:8787. Keep form fields, normal site redirects and
email/privacy copy unchanged unless asked. Do not add legacy API redirects.
All deploy scripts delegate to the root verified Vite+ release. Read
`../infra/README.md` before the explicitly confirmed first migration. Never add
CNAMEs, Pages setup or client backend code. `assets:dev` tests built routing;
do not relax API CORS to make a production build work in a local preview.

Never commit `.env` or `.dev.vars`. Explain dependencies. Do not commit, push,
deploy or change remote resources unless asked.
