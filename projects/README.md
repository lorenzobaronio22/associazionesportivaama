# Progetti · landing pages and form API

Two small Cloudflare projects that share the `projects.associazionesportivaama.org`
origin:

| Folder | What it is | Deploy |
| --- | --- | --- |
| `site/` | Astro static site. One page per project: `/project-one`, `/project-two`, … | Worker with static assets, custom domain `projects.associazionesportivaama.org` |
| `api/` | Hono Worker. Form targets under `/api/*` | Route `projects.associazionesportivaama.org/api/*` on the same zone |

Because the API is behind `/api/*` on the same origin, the pages call it with a
relative path and need no CORS setup.

## Local development

```bash
cd projects/site && npm install && npm run dev   # Astro on 127.0.0.1
cd projects/api && npm install && npm run dev    # Hono Worker on 127.0.0.1
```

The Astro dev server proxies `/api/*` to `http://127.0.0.1:8787` (the API
dev port). Start both dev servers to call forms from the site with a relative
`/api/...` path.

## Deploy

Deploy the site first: its custom domain creates the DNS record for
`projects.associazionesportivaama.org`, which the API route needs.

```bash
cd projects/site && npm run deploy
cd projects/api && npm run deploy
```

Secrets (Resend key) are set per Worker from its own folder with
`npx wrangler secret put RESEND_API_KEY`. Never commit `.dev.vars`.

## New project page

Add a folder or file under `site/src/pages/` (`project-name.astro` for
`/project-name`). A form posts to `/api/forms/<project-name>`.
