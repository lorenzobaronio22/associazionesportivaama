# AGENTS.md

The contract for every change to this repository, human or agent.

## What this project is

- A Cloudflare Worker (Hono) that serves `/api`, `/mcp` and the Vite/React SPA.
- Data lives in D1 through Drizzle. `worker/domain/members.ts` (`memberStore`) is
  the single write path for members and their cards: REST and MCP both call it,
  and the import zones in `eslint.config.js` fail the build on a route that
  queries Drizzle itself.
- Auth is Better Auth; npm is the package manager and `package-lock.json` is
  committed. Italian is the UI and API-message language; code is English.

## UI components

`src/components/ui` holds shadcn/ui primitives as **adapted** copies: trimmed to
what this app uses, with comments where they differ from the registry. Keep them
that way, and keep the comments.

- Never run `shadcn add --overwrite` on a file that already exists here; it
discards the adaptation. When a component needs the registry's newer markup,
open `add <name> --diff` and port the part that matters.
- The CLI's diff output is not what would be written: it imports `cn` from
  `"cn"` and Radix from the `radix-ui` umbrella package. This project uses
  `@/lib/utils` and the individual `@radix-ui/react-*` packages, so re-point
  those imports before saving a pasted component.
- Icons take their size explicitly (`className="size-4"`, `size-3` in a badge).
  `data-icon` is not wired into `button.tsx`, so it is not a convention here.
- Field validation is `data-invalid` on `Field`, `aria-invalid` on the control,
  `aria-describedby` pointing at `FieldError`. Hints stay `FieldDescription`,
  which never turns red.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Vite dev server (Worker + SPA) on 127.0.0.1 |
| `npm run build` | `tsc -b` then the Vite build |
| `npm run typecheck` | `tsc -b`, incremental |
| `npm run lint` | ESLint over `worker` and `src`, including the import zones |
| `npm test` | Vitest, one non-interactive run |
| `npm run test:watch` | Vitest in watch mode |
| `npm run types` | Regenerate `worker-configuration.d.ts` (commit the result) |
| `npm run types:check` | Fail if `worker-configuration.d.ts` is stale |
| `npm run check:types` | Fail if a generated type file is missing, ignored or uncommitted |
| `npm run verify` | The local merge gate: every stage below, offline |
| `npm run verify:types` | Fail if a generated type file is missing, ignored or uncommitted |
| `npm run verify:typecheck` | `tsc -b --force`, ignoring cached build info |
| `npm run verify:generated` | Fail if `worker-configuration.d.ts` is stale |
| `npm run verify:db` | Fail if migrations do not rebuild, match the journal, or cover `schema.ts` |
| `npm run verify:immutable` | Fail if an applied migration was edited, deleted or never sealed |
| `npm run verify:size` | Fail if a source file grew past its cap, or an exception line went stale |
| `npm run verify:readme` | Fail if the README's role list no longer matches `RUOLI` (`-- --write` rewrites it) |
| `npm run verify:test-files` | Fail if a test file sits outside vitest's `include` |
| `npm run verify:test` | Vitest, dot reporter |
| `npm run deploy` | Build and `wrangler deploy` |
| `npm run db:generate` | Drizzle migration from `worker/db/schema.ts` |
| `npm run db:seal` | Record the checksum of each new migration (append-only: never rewrites one) |
| `npm run db:migrate:local` | Apply migrations to the local D1 |
| `npm run db:migrate:remote` | Print the D1 Time Travel bookmark, then apply migrations to the production D1; it stops if the bookmark cannot be read |
| `npm run rollback` | Roll the deployed Worker back one version; `-- <VERSION_ID>` picks an older one |
| `npm run db:bookmark` | Print the current D1 Time Travel bookmark and its restore command; remote only, so it takes no `--remote` |
| `npm run db:backup` | Export the remote D1 to `backups/iam-app-<date>.sql` (gitignored, holds personal data) |
| `npm run db:check-backup` | Check the newest dump: row count per table and foreign keys. `-- --dev` also replaces the local dev D1 in `.wrangler/state` (no undo) and clears `jwks`, whose key the local secret cannot decrypt. It warns when the dump still has pending migrations. `-- --clear-keys` clears only `jwks` in the local dev D1, for a restore loaded another way. Local files only, so it stays out of `verify` |

`npm run typecheck` is incremental and can pass off a stale `tsbuildinfo`.
After moving code between files, `npx tsc -b --force` is the trustworthy form.

## Local gate

`npm run verify` is the merge gate. It is **offline and deterministic**: it
reads the tree, builds into `node_modules/.tmp`, and applies migrations to a
throwaway D1 under the OS temp directory. It must never touch `.wrangler/`,
`.dev.vars` or the network — a check that needs Cloudflare credentials or a
remote database does not belong in it. Each stage is named, so a failure ends
with `verify stopped at: <stage>`.

Every new check goes into `npm run verify`. Nothing enforces it automatically
yet: there is no CI provider, no hook and no `pre-push`, so it is a habit until
one exists. Do not describe it as CI.

## Structural checks

These stages hold a shape that prose alone used to promise.

`lint` carries `no-restricted-imports` zones in `eslint.config.js`. Their
messages name the rule and the fix, so a failure is a correction, not a puzzle.

- Routes, MCP tools and `worker/index.ts` may not import `drizzle-orm`,
  `worker/db/schema`, `worker/db/auth-schema`, or the `schema` re-export of
  `worker/db` (it holds every table). `createDb` stays legal: hand it to a store.
  The store in `worker/domain` is the single write path; add a method to it
  instead.
- `worker/domain/**` may not import `worker/routes/**`, `../index`,
  `worker/mcp/**` or `../auth`: those load Hono, better-auth and the bindings,
  and the pure rules here must stay unit-testable in node. `../env` and
  `../types` stay allowed — `access.ts` reads config values, type-only.
- `src/**` may not import `worker/**` except `auth-errors`, `catalog-fields`,
  `catalog-rules`, `edition-link-rules`, `member-fields`, `member-rules`,
  `numerator-rules`, `password-rules` and `wire`, through their `src/lib/*`
  re-exports. Those nine are exactly what `tsconfig.app.json` compiles. Sharing
  anything else with the browser is a new entry in the zone, which is a
  deliberate edit — not a new import.

`size` runs `scripts/check-file-size.mjs`: no source file over 400 lines. The
files already over it are listed there with their reason, and the list only
shrinks — a file that is gone or back under the cap fails until its line is
deleted. Tests are exempt: they grow with behaviour by design.

`immutable` runs `scripts/check-migrations-immutable.mjs`: every `.sql` in
`drizzle/migrations` has a sha256 in `drizzle/migrations.checksums.json`, written
by `npm run db:seal` when the migration is added. `verify:db` proves the
migrations rebuild a database and match the journal, and an edit in place still
does both — a changed digest is the only thing that catches it, and by then the
change is already on a remote database. Sealing only appends: it refuses an
existing digest, and refuses to forget a migration that disappeared, so a real
change needs the next numbered file.

`readme` runs `scripts/check-readme-vocabulary.mjs`: the role list in the
README sits between `<!-- ruoli:start -->` and `<!-- ruoli:end -->` and must
equal `RUOLI`, so a new ruolo is one edit in `member-fields.ts` plus
`node scripts/check-readme-vocabulary.mjs --write`.

`test-files` runs `scripts/check-test-layout.mjs`: it reads `test.include` from
`vitest.config.ts` and fails on a `*.test.*` or `*.spec.*` file that no pattern
matches, because vitest would never run it and the suite would go green without
it. It also fails when a pattern matches no file at all.

## Generated files

`worker-configuration.d.ts` is committed on purpose: `tsconfig.worker.json` reads
it through `compilerOptions.types`, so a clone typechecks with nothing to run
first. It is output — never hand-edit it. After changing `wrangler.jsonc` vars,
bindings or the compatibility date, run `npm run types` and commit the file.
`npm run types:check` proves it matches what wrangler would write;
`npm run check:types` proves a clone will actually receive it. `wrangler types`
also reads `.dev.vars`, so regenerate with your local env file in place: without
it the `BETTER_AUTH_SECRET: string` member disappears from `Env`.

## Definition of done

A change is finished only when **both** `npm test` and `npm run typecheck` pass,
plus `npm run build` when build inputs changed. For pre-merge checks, `npm run
verify` supersedes that pair: it runs the same tests and a forced typecheck, plus
the generated-types, migrations and schema-drift gates. Quote the commands and
their results in the report. Never claim a check you did not run. `npm test` first
runs the generated-types guard through `pretest`, so a red guard is a red suite,
not a warning.

## Testing contract

- Every behavior change ships with tests in the same change. No "tests in a
  follow-up".
- Every bug fix ships with a regression test that fails before the fix.
- A test that needs real SQL uses `worker/test/d1-memory.ts`: an in-memory
  SQLite with the committed migrations applied, wrapped in the D1 shape Drizzle
  calls. It needs no network and no `.wrangler/` state, so it belongs in
  `verify` like any other test.
- Tests sit next to the code they cover: `worker/**/*.test.ts`. New pure logic
goes into `worker/domain/member-rules.ts` (no drizzle, no env, no I/O) so it
stays unit-testable in node. Do not test private helpers of `members.ts`; move
the rule into `member-rules.ts` instead. `npm run verify:test-files` fails on a
test placed anywhere vitest's `include` does not reach.
- Assert the Italian message strings exactly (`expect(error.message).toBe(...)`).
  They are the API contract: the SPA and MCP clients show them verbatim. The
  handler-level strings are part of it too: `"Risorsa non trovata."` for an
  unknown `/api` path, `"Errore interno del server."` for an unexpected failure
  (`app.notFound` and `app.onError`) and `"Metodo non consentito."` for a known
  path with the wrong method — where the `Allow` header is part of the contract
  too: sorted, uppercase, comma-separated, and only methods that really exist
  for that path.
- Determinism: fake the clock with `vi.setSystemTime`, never read the real one.
  No network, no D1, no sleeps.
- Import `describe`, `it`, `expect`, `vi` from `"vitest"`; there are no globals.
- Never weaken, skip or delete an assertion, and never edit a test to match
  buggy output just to get green. If the contract genuinely changed, update the
  test and say so explicitly in the change description. A bug you find while
  writing tests gets a `// FIXME:` test pinning current behavior and a line in
  the report, not a silent fix.

| If you change | Update |
| --- | --- |
| a validation limit, regex or message | `worker/domain/member-rules.test.ts` |
| the renewal window or expiry rules | `member-rules.test.ts` (`renewalOf`, `resolveExpiry`) |
| the sign-up allowlist | `worker/domain/access.test.ts` |
| a domain enum value or its Italian label | `worker/domain/member-fields.test.ts`, then `node scripts/check-readme-vocabulary.mjs --write` for the README |
| an HTTP status mapping or an error message | `worker/routes/http.test.ts` |
| `wrangler.jsonc` vars, bindings or `compatibility_date` | `npm run types`, then commit `worker-configuration.d.ts` |
| `drizzle/migrations` or `worker/db/schema.ts` | `npm run verify:db`, then `npm run db:seal` for the new migration — never for an applied one |
| where a test file lives | `worker/**/*.test.ts`, or extend `vitest.config.ts` — `npm run verify:test-files` fails on a file vitest would skip |
| an import that crosses a zone (route → Drizzle, SPA → `worker/**`, domain → routes) | `eslint.config.js`: the failure names the zone, nothing else will notice |
| a source file crossing 400 lines | `scripts/check-file-size.mjs` — split the file, do not raise the cap |
| a user-facing route, label, aria-label/id or precondition (env var, table, allowlist entry) | the matching file in `.agents/skills/verify-iam/features/` |

Covered today: the pure domain rules, the vocabulary, the `/api` error contract
(`worker/routes/http.test.ts`: `app.onError`, `app.notFound`,
plus the `/api/health` regression), the card numbering path, which runs the
real batch against an in-memory database (`worker/domain/member-cards.test.ts`),
and `memberStore.update` — which fields change, the audit line, and the no-op
that writes nothing (`worker/domain/members.test.ts`).
Not covered: the rest of `memberStore` (needs D1), the `/api/auth/*` and `/mcp`
surfaces (need a real D1 and credentials), and the SPA.

## Boundaries

- Do not edit `wrangler.jsonc` vars or secrets; never commit `.dev.vars` or
  `.env`.
- Migrations are append-only: never edit an applied migration, add the next
  numbered file. `npm run db:seal` records the new one; `verify:immutable`
  fails on an edited, deleted or unsealed file.
- Do not change an HTTP status mapping or an error string without a test.
- Do not add a dependency without saying why in the change description.
- Do not commit, push or deploy unless the person asked for it.
