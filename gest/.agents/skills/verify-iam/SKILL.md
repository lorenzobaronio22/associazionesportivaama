---
name: verify-iam
description: "Drive the Gest association client (static React SPA with the shared API Worker) against a real local instance with local D1, and capture evidence. The /verify-iam alias is retained for compatibility."
disable-model-invocation: true
---

# Verify Gest

The skill's `verify-iam` name is retained as a compatibility alias.

## Architecture update: API/client split

The launch and same-origin commands below record the former combined app.
For the current monorepo, start `npm run dev` in `api/` (127.0.0.1:8787) and
`gest/` (127.0.0.1:5173), and open the client on 127.0.0.1 consistently.
Run health, auth and D1 commands from `api/` against port 8787; D1 state and
local bindings now belong to that package. Do not reset the shared D1 state:
it also contains the public form database. Run `npm run verify` from the
repository root for the offline gate. Never copy credentials from the old app.
Local D1 is now in `api/.cloudflare/state`, the database is `ama`, and it is
queried from `api/` with `cf d1 raw` (see Evidence).
Browser tool names below are historical; use the browser tool available in the
current coding harness. These changed launch instructions still need a fresh
browser journey; do not treat this note as UI verification evidence.

This is the app-level proof loop for **Gest**: a static React client and a Hono
API Worker on separate origins, reading and writing D1 through Drizzle. It exists because
`npm run verify` is deliberately offline — it never launches the app, never
touches local D1 and never opens a browser. Use this skill when the question
is "does the real app do this?", and `npm run verify` when the question is "is
the tree still sound?".

Read this file cold; it assumes no previous chat.

Feature-specific journeys live in `features/` (index in `features/README.md`).

## Launch

**Reuse the instance that is already running, unless there is none.** Vite's
command lock refuses a second dev server for this project ("Found another Vite
dev process for this project at http://localhost:5173/ (PID …)"), so a second
`npm run dev` fails.

```bash
# Is something already serving this repo?
lsof -nP -iTCP:5173 -sTCP:LISTEN
curl -s http://localhost:5173/api/health      # {"ok":true}
```

Start only when nothing answers:

```bash
npm run dev > .verification/dev-server.log 2>&1 &
echo $!    # record this PID; it is the only process cleanup may kill
```

- Port **5173**, URL **`http://localhost:5173`**. `npm run dev` binds
  `localhost`, which on macOS resolves to `::1`; `http://127.0.0.1:5173` does
  **not** answer (verified 2026-12-07). Do not "fix" that with `--host`, and do
  not pass `--bypass-lock` to get a second instance: two writers sharing
  `.cloudflare/state` is exactly the corruption this rule prevents.
- Data is local D1 in `api/.cloudflare/state/v3/d1`. A usable instance means the
  schema is applied. On a **fresh checkout** (no `.cloudflare/state`, e.g. a
  scheduled runner) apply it once with `npm run db:migrate:local` before
  `npm run dev`; it creates the schema and seeds nothing, which is the state a
  journey starts from. On an instance you created you may reset with
  `rm -rf .cloudflare/state .wrangler/state && npm run db:migrate:local`
  (from `api/`; a leftover `.wrangler/state` would be copied back). That deletes local dev
  data: never run it against the person's instance — ask first.
- `.dev.vars` supplies `APP_URL`, `ALLOWED_EMAILS` and the auth secret. With an
  empty `ALLOWED_EMAILS` and a `localhost`/`127.0.0.1` `APP_URL`,
  `worker/domain/access.ts` allows **any** email to sign up, so verification
  needs no credential. A populated list still narrows local sign-up to it: if
  the form answers *Registrazione non riuscita*, that list is why.
- First load compiles the SPA on demand: the health route answers before the
  shell is ready. Wait for the login screen to render, not just for the port.
- Teardown is `kill <recorded PID>`. Never `pkill -f`, `killall` or a pattern
  match — the agent's own command line can contain the same words.

## Doctor

Read-only, run before the first drive and again after anything surprising:

```bash
curl -s http://localhost:5173/api/health
# {"ok":true}

curl -s -o /dev/null -w '%{http_code}\n' http://localhost:5173/api/members
# 401 — the auth middleware is alive and answering JSON without a session

curl -s http://localhost:5173/api/members | head -c 120
# {"message":"Autenticazione richiesta."}

lsof -nP -iTCP:5173 -sTCP:LISTEN
# one `node` line: Vite for this repo
```

Interpretation:

- health 200 but `/api/members` 500 → D1 or `.dev.vars` is missing; read
  `.verification/dev-server.log` (it prints `Using secrets defined in .dev.vars`
  when the file was found).
- `/api/members` 200 without a cookie → you are talking to something else, or a
  proxy is stripping auth. Stop.
- Port owned by a process that is not this repo's Vite → do not drive it.

## Drive

Harness: the agent's Chromium browser, through three tools —
`preview {action:"open", url}` for the tab, `preview_page` for the page
(`snapshot`, `click`, `type`, `press`, `wait`) and `preview_debug` for what a
snapshot cannot show (`screenshot`, `logs`, `evaluate`). Playwright and Cypress
are **not** installed in this repo; do not add them for a one-off proof.

Rules that make the difference here:

- `preview_page {action:"snapshot"}` returns a `uid` per node. Every re-render
  invalidates them: after each click, type or navigation, take a fresh snapshot
  before the next action.
- Pass that `uid` to `preview_page {action:"click"}` and
  `preview_page {action:"type"}`, or a CSS selector such as `#member-name`.
  Prefer stable handles: `id` (`#member-name`, `#card-amount`, `#edition-start`),
  or the accessible name. Interactive controls carry Italian `aria-label`s
  (`Modifica <nome>`, `Archivia <nome>`, `Aggiungi associato`,
  `Tipo di tessera su cui calcolare lo stato`).
- Forms are React controlled. `preview_page {action:"type"}` sends real input
  events and is the only correct way to fill them; setting `element.value` in
  `preview_debug {action:"evaluate"}` leaves state untouched and the form
  submits empty.
- `preview_page {action:"wait"}` answers `met:false` when the target never
  appears, so read `met` and wait on visible text or a selector, not an
  `aria-label`: the 2026-12-13 run waited on `Aggiungi associato` and got
  `met:false`.
- The members list is one list at every width: `<ul>` with one `<li>` per
  member, no table. The row stacks its facts under the name and wraps them, so
  a phone shows the whole row instead of a table scrolled sideways. The
  `aria-label`s are the same at every width, so one recipe covers all.
- After a journey, read `preview_debug {action:"logs"}` (console + network). A
  failed `/api` call shows up there before it shows up in the UI toast.

Sign in or create an account (local; any address works while `ALLOWED_EMAILS`
is empty):

1. `preview {action:"open", url:"http://localhost:5173/login"}`.
2. `preview_page {action:"snapshot"}`, then click **Crea un account** (the button
   under the form) with `preview_page {action:"click"}`.
3. Snapshot again, then fill `#name`, `#email` (use `<something>@example.test`)
   and `#password` (minimum 8 characters — `worker/domain/password-rules.ts`)
   with `preview_page {action:"type"}`.
4. Click **Registrati**. Success lands on `/` with the sidebar and the members
   list.

## Evidence

Write evidence to `.verification/<YYYY-MM-DD>-<feature>/` (gitignored). Never
inside `.agents/skills/` and never committed.

For each proof capture all three:

1. **The action**: what you clicked/typed, with the exact handle used.
2. **The visible end state**: `preview_debug {action:"screenshot",
   savePath:".verification/<run>/<name>.png"}` into the evidence directory, plus
   the exact strings read from the snapshot (e.g. the count line
   `4 associati.` and the row `Collaudo Verifica`).
3. **The side effect**: this app appends every mutation to `audit_log`, which is
   the strongest proof that the write went through the real path:

```bash
npx cf d1 raw 00000000-0000-4000-8000-000000000000 --local --persist-to .cloudflare/state \
  --sql "select actor_label, source, action, detail from audit_log order by created_at desc limit 3"
```

`source` is `web` or `mcp`, `actor_label` is the signed-in email, `action` is
e.g. `members.create`, and `detail` is the Italian field diff. A screen that
changed without a matching row is not proof.

Proof standards: exercise the real user path (no internal setters, no test-only
endpoints), capture the action **and** the resulting state, verify the side
effect, and keep the evidence when you tear the run down.

## Cleanup

- Kill only the dev server **you** started, by recorded PID. If you reused the
  person's running instance, leave it running.
- Remove the data you created through the UI, not with SQL: archive the test
  member with **Archivia <nome>** (reversible from **Cessati**), archive test
  editions/numerators with their own dialogs. A test member left in the list is
  residue the next run will trip over.
- Close the browser tab you opened.
- `.verification/…` stays: it is the proof, not scratch.

## Helpers

No scripts are shipped. The commands above are the helpers — run them verbatim.

If a helper is ever added to this skill: make it executable (`chmod +x`), show
its invocation in this file, give destructive commands a `--dry-run`, print JSON,
and make error messages say what the agent should do next.

## Prove it before handing it over

A generated skill that was never executed is a draft. After changing this file or
a feature file, run Launch → Doctor → one mapped journey → Evidence → Cleanup
once, and keep the evidence. If a step failed, fix the step — not the journey.

When the app changes: update the matching feature file in the same change (the
`AGENTS.md` table names the trigger). Periodically, re-drive every feature and
reconcile it against source; a feature that cannot be reached is recorded with
its concrete prerequisite, never weakened into a pass.
