# Harden mode — codebase-architecture (Gest)

Historical prompt: the architecture hypotheses below predate the API/client
split. Current clients are `gest/` and `project/`, and server sources and gates
live in `api/`. Read the current root and package AGENTS.md files first; do not
run the historical same-origin setup without reconciling its paths.

A prompt to paste into a **fresh** session in this repo. It assumes the reader
has no memory of the chat that produced it. Everything below the rule is the
prompt; copy from there.

The skill it drives is installed at `.agents/skills/codebase-architecture/`
(`SKILL.md` plus `references/`). Harden mode only — Design and Deepen are
deliberately out of scope.

---

Use the `codebase-architecture` skill in `.agents/skills/codebase-architecture/SKILL.md`
in **Harden mode only**. Read `SKILL.md` first, then
`references/enforcement-ladder.md`, `references/guardrail-tooling.md` and
`references/verification-tiers.md`. Do not run Design or Deepen: the structure
is not in question here — only whether it holds.

Read `AGENTS.md` before anything else. It is the contract for this repository
and this prompt does not override it.

## Context you may rely on

- Cloudflare Worker (Hono) serving `/api`, `/mcp` and the Vite/React SPA from one
  origin; data in D1 through Drizzle. `worker/domain/members.ts` (`memberStore`)
  is documented as the single write path for members and their cards; REST and
  MCP both call it.
- Existing enforcement: `npm run verify` (named stages `guard`, `typecheck`,
  `generated`, `db`, `lint`, `test`, run through `scripts/run-stage.mjs`), plus
  `scripts/check-migrations.mjs` and `scripts/check-generated-types.mjs`.
  `eslint.config.js` is flat config with `typescript-eslint`
  (`no-explicit-any`, `no-floating-promises`, `no-unused-vars`) and
  `react-hooks`.
- There is **no CI provider, no hook and no pre-push**. `npm run verify` is a
  habit, not a gate. Do not describe it as CI, and do not add one unless asked.
- `npm run verify` must stay offline and deterministic: no network, no
  Cloudflare credentials, no local D1 state, no `.dev.vars`, no remote D1.

## Hypotheses — verify each, do not assume

For every one, open the real files and return a verdict: **genuine drift**,
**legitimate role** (the same import is correct where it sits), or **no code on
that boundary yet**. Cite file:line. Dropping a hypothesis is a good outcome;
Harden mode must not manufacture findings.

1. "`memberStore` is the single write path" is prose only — nothing stops
   `worker/routes/*` or `worker/mcp/server.ts` from importing `drizzle-orm` or
   `worker/db/schema` directly.
2. `worker/domain/*` may have grown imports of routes, `env` or I/O, which would
   quietly make its pure-rule tests unreachable (the "no locality" failure).
3. `src/**` and `worker/**` may reach across the SPA/Worker seam.
4. No graph check exists: cycles and cross-feature coupling are invisible.
   No size ratchet exists either — `src/pages/services.tsx` was ~1079 lines,
   `src/pages/members.tsx` ~874 and `worker/mcp/server.ts` ~724 at the time this
   prompt was written; re-measure rather than trusting these numbers.
5. `AGENTS.md` states rules with no check behind them. List every one, and say
   which rung of the enforcement ladder each is on.

## Deliverables, in this order

1. **Drift report first, then stop.** One table: hypothesis, verdict, evidence
   (file:line), what an agent could do today that the rule forbids. Show it and
   wait. Do not wire anything before this is on screen.
2. **At most three checks**, chosen by the failure each prevents, strongest
   mechanism first (structure > lint/CI > prose > review). Candidate set, in
   preference order — substitute freely if the report says otherwise:
   - `no-restricted-imports` zones in `eslint.config.js`: Drizzle/schema only
     from `worker/db/**` and `worker/domain/**`; `worker/domain/**` may not
     import `worker/routes/**` or `worker/index.ts`; `src/**` may not import
     `worker/**`.
   - one graph check for runtime cycles and cross-feature coupling
     (dependency-cruiser, or `eslint-plugin-boundaries` if it can carry the same
     rule — pick one, and justify the dependency in one sentence).
   - a shrink-only file-size ratchet over `worker/**` and `src/**`.
3. **Each check is a named stage in `npm run verify`**, added through
   `scripts/run-stage.mjs` so a failure ends with `verify stopped at: <stage>`.
   Offline. Deterministic.
4. **Each ships green.** Pre-existing violations go into an exception list that
   names the file and the reason, fails on a stale entry, and may only shrink.
   A guard that lands red teaches everyone it is noise.
5. **Prove each one bites.** Plant the violation, quote the failing output,
   revert, quote the green output. A guard whose glob matches nothing passes
   forever; a passing check looks exactly like a working one.
6. **The failure message names the fix**: the rule, the offending import or size,
   and where the code belongs instead.
7. **Update `AGENTS.md` in the same change**: add the new stages to the Commands
   table, replace any prose promise the check now enforces with a pointer to the
   check, and do not restate the same rule twice. Keep its existing voice.

## Constraints

- Do not edit `cloudflare.config.ts` vars or secrets, or `.dev.vars`. Migrations are
  append-only. The Italian API messages are contract — tests assert them
  verbatim, so no message changes.
- Do not touch `src/components/ui/` (adapted shadcn copies) — outside this task.
- No dependency without a one-line reason in the report.
- Do not commit, push or deploy.
- Finish by running and quoting: `npm run lint` and `npm run verify`. If a stage
  is red for a pre-existing reason, report it — never silence, skip or weaken an
  existing check to get green.

## Done means

- The drift report exists, and every hypothesis has a verdict with evidence.
- `npm run verify` is green and now fails on each planted violation with a
  message naming the fix.
- Every exception-list entry has a reason, and the list can only shrink.
- `AGENTS.md` points at the checks instead of promising them.
- The report quotes each command and its result.

If the report finds fewer than two genuine failures, say so and stop rather than
inventing a third check.
