#!/usr/bin/env node
/**
 * Applied migrations never change.
 *
 * `npm run verify:db` rebuilds a database from `drizzle/migrations` and compares
 * the journal, so editing an applied migration in place passes: the edited file
 * is what gets applied, and the journal still lists it. The database that
 * already ran the old version is where it shows up — in production, at the next
 * deploy, with no test between.
 *
 * So each migration carries a sha256 in `drizzle/migrations.checksums.json`,
 * written when it is sealed (`npm run db:seal`). Adding a migration seals the
 * new file; editing an applied one breaks its digest. Sealing only ever
 * appends: it never rewrites an existing digest, so a real change needs the
 * next numbered migration.
 *
 * Dependency-free node ESM, reads the tree and one committed file: no git, no
 * network, no D1.
 */
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const migrationsDir = join(root, "drizzle/migrations");
const sealFile = join(root, "drizzle/migrations.checksums.json");
const sealing = process.argv.includes("--seal");

const NOTE =
  "Sealed by `npm run db:seal`. An applied migration never changes: add the next " +
  "numbered file instead. `npm run verify:immutable` fails on an edited, deleted " +
  "or unsealed migration.";

function fail(message) {
  console.error(message);
  process.exit(1);
}

const sqlFiles = readdirSync(migrationsDir)
  .filter((file) => file.endsWith(".sql"))
  .sort();

// A gate with nothing to check passes forever; say so instead.
if (sqlFiles.length === 0) {
  fail(`drizzle/migrations: no .sql file found — this check would pass on nothing.`);
}

const digest = (file) => createHash("sha256").update(readFileSync(join(migrationsDir, file))).digest("hex");

let sealed = new Map();
if (existsSync(sealFile)) {
  const parsed = JSON.parse(readFileSync(sealFile, "utf8"));
  if (!Array.isArray(parsed.migrations)) fail(`${sealFile}: expected a "migrations" array.`);
  sealed = new Map(parsed.migrations.map((entry) => [entry.file, entry.sha256]));
} else if (!sealing) {
  fail(
    "drizzle/migrations.checksums.json: missing, so nothing records what was applied.\n" +
      "  Run `npm run db:seal` to write it, and commit the result.",
  );
}

const missingFromDisk = [...sealed.keys()].filter((file) => !sqlFiles.includes(file));

if (sealing) {
  // Never silently forget a sealed migration: dropping its line is a decision.
  if (missingFromDisk.length > 0) {
    for (const file of missingFromDisk) {
      console.error(`${file}: sealed but no longer in drizzle/migrations (deleted or renamed?)`);
    }
    fail("  Restore the file, or delete its line in drizzle/migrations.checksums.json deliberately.");
  }
  for (const file of sqlFiles) {
    if (!sealed.has(file)) sealed.set(file, digest(file));
  }
  const migrations = [...sealed.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([file, sha256]) => ({ file, sha256 }));
  writeFileSync(sealFile, `${JSON.stringify({ note: NOTE, migrations }, null, 2)}\n`);
  console.log(`ok: ${migrations.length} migration(s) sealed in drizzle/migrations.checksums.json`);
  process.exit(0);
}

const problems = [];
for (const file of sqlFiles) {
  const expected = sealed.get(file);
  if (!expected) {
    problems.push(
      `${file}: not sealed, so nothing proves it was never edited.\n` +
        "  Run `npm run db:seal` and commit drizzle/migrations.checksums.json.",
    );
  } else if (expected !== digest(file)) {
    problems.push(
      `${file}: changed after it was applied — its sha256 is ${digest(file).slice(0, 12)}…, ` +
        `sealed as ${expected.slice(0, 12)}….\n` +
        "  Migrations are append-only: restore this file and put the change in the next\n" +
        "  numbered migration (`npm run db:generate`). Never edit or delete a sealed digest.",
    );
  }
}
for (const file of missingFromDisk) {
  problems.push(
    `${file}: sealed but no longer in drizzle/migrations (deleted or renamed?).\n` +
      "  Restore it: an applied migration cannot be removed or renumbered.",
  );
}

if (problems.length > 0) {
  for (const problem of problems) console.error(problem);
  process.exit(1);
}
console.log(`ok: ${sqlFiles.length} migration(s) unchanged since they were sealed`);
