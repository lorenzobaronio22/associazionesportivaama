#!/usr/bin/env node
/**
 * Keeps the README's role list equal to `RUOLI`.
 *
 * The vocabulary lives in `worker/domain/member-fields.ts`; the README shows the
 * same roles to a reader. A hand-kept copy drifts on the next role, so the row
 * carries markers and the roles are read from the module that validates them.
 *
 * Imported, not scraped: `member-fields.ts` imports nothing, and node strips the
 * types itself, as `check-test-layout.mjs` and `check-migrations.mjs` already do
 * with their configs. Reading the declaration as text would tie this check to
 * its formatting.
 *
 * Usage:
 *   node scripts/check-readme-vocabulary.mjs          # check: what `verify` runs
 *   node scripts/check-readme-vocabulary.mjs --write  # rewrite the list in place
 *
 * Reads the tree and, with `--write`, one markdown file: no git, no network, so
 * it belongs in `npm run verify`.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const file = resolve(root, "README.md");
const declarationFile = resolve(root, "worker/domain/member-fields.ts");
const LIST = /<!-- ruoli:start -->([\s\S]*?)<!-- ruoli:end -->/;

function fail(message) {
  console.error(message);
  process.exit(1);
}

let RUOLI;
try {
  ({ RUOLI } = await import(pathToFileURL(declarationFile).href));
} catch (error) {
  fail(`worker/domain/member-fields.ts: could not be imported (${error.message})`);
}

// An empty list would make this check pass on a README row that shows nothing,
// the same way an empty vitest include would make the suite green.
if (!Array.isArray(RUOLI) || RUOLI.length === 0) {
  fail("worker/domain/member-fields.ts: RUOLI is empty, so there is no role list to check against.");
}

const source = readFileSync(file, "utf8");
const listed = LIST.exec(source);
if (!listed) {
  fail("README.md: the `ruolo` row lost its <!-- ruoli:start --> … <!-- ruoli:end --> markers");
}

const expected = RUOLI.join(", ");
if (listed[1] === expected) {
  console.log(`ok: README.md lists the ${RUOLI.length} roles of RUOLI`);
  process.exit(0);
}

if (process.argv.includes("--write")) {
  writeFileSync(file, source.replace(LIST, `<!-- ruoli:start -->${expected}<!-- ruoli:end -->`));
  console.log(`README.md: role list written from RUOLI (${RUOLI.length} roles)`);
  process.exit(0);
}

fail(
  [
    "README.md: the role list no longer matches RUOLI",
    `  expected: ${expected}`,
    `  found:    ${listed[1]}`,
    "  fix: node scripts/check-readme-vocabulary.mjs --write",
  ].join("\n"),
);
