# Progetti · landing pages and form API

Two small Cloudflare projects that share the `projects.associazionesportivaama.org`
origin:

| Folder | What it is | Deploy |
| --- | --- | --- |
| `site/` | Astro static site. One page per project: `/project-one`, `/project-two`, … | Worker with static assets, custom domain `projects.associazionesportivaama.org` |
| `api/` | Hono Worker. Form targets under `/api/*` | Route `projects.associazionesportivaama.org/api/*` on the same zone |

The site and the API are separate apps. In production both use the domain
`projects.associazionesportivaama.org`: the site serves the pages, the API
worker serves `/api/*`. Pages post forms to
`https://projects.associazionesportivaama.org/api/...`.

## Local development

```bash
cd projects/site && npm install && npm run dev   # Astro on http://127.0.0.1:4321
cd projects/api && npm install && npm run dev    # Hono Worker on http://127.0.0.1:8787
```

Start both dev servers to use the forms. In dev, pages post the form to
`http://127.0.0.1:8787`; the API answers with a `303` redirect to the same
localhost origin the page came from (the site's `Origin` header), so the Astro
dev port does not need to be fixed.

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
`/project-name`). A form posts to `<api host>/api/forms/<project-name>`.
