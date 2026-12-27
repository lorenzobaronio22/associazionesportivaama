# Associazione Sportiva AMA

Monorepo for the association's websites and services, deployed on Cloudflare.

| Folder | What it is | Where it runs |
| --- | --- | --- |
| `iam-app/` | Management app: member register, service catalogue, MCP access | `gest.associazionesportivaama.org` |
| `projects/` | Project landing pages and their form API | `projects.associazionesportivaama.org` |

Each app folder (`iam-app/`, `projects/site/`, `projects/api/`) is an
independent npm project with its own `package.json`, lockfile, `wrangler.jsonc`
and deploy scripts. Run its commands from inside that folder.

## Commands

```bash
cd iam-app && npm run dev        # management app (Worker + SPA)
cd projects/site && npm run dev  # project landing pages (Astro)
cd projects/api && npm run dev   # form API (Hono Worker)
```
