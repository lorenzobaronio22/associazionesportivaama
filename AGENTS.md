# AGENTS.md

Monorepo for the Associazione Sportiva AMA websites. Each folder is an
independent project with its own contract:

- `iam-app/` — management app. Read `iam-app/AGENTS.md` before any change
  there. Its local merge gate is `npm run verify`, run from `iam-app/`. Its
  skills live in `iam-app/.agents/` and `iam-app/.claude/` and use paths
  relative to `iam-app/`, so run iam-app work from that folder.
- `projects/` — project landing pages (`site/`, Astro) and their form API
  (`api/`, Hono Worker). Read `projects/README.md`.

General rules for the whole repository:

- Do not edit `wrangler.jsonc` vars or secrets; never commit `.dev.vars` or
  `.env`.
- Do not add a dependency without saying why in the change description.
- Do not commit, push or deploy unless the person asked for it.
