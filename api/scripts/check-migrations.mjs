#!/usr/bin/env node
/**
 * Offline schema gate: the committed migrations must rebuild the database from
 * empty, the journal must agree with the .sql files, and `worker/db/schema.ts`
 * must already be migrated.
 *
 * All three checks run before anything is reported, so one run lists every
 * problem. Everything happens in an OS temp directory: no local D1 state is
 * touched, no network, no remote calls. Dependency-free node ESM.
 */
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { resolveLocalBin } from "../../scripts/local-bin.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const problems = [];
// Any UUID: it only names the throwaway database.
const databaseId = "00000000-0000-4000-8000-000000000000";
// Where every `cf d1 migrations apply` in this repository reads from.
const migrationsDir = "drizzle/migrations";

/** A path the gate cannot determine is never defaulted: stop and say so. */
function fail(message) {
  console.error(message);
  process.exit(1);
}

let drizzleConfig;
try {
  // Imported, not scraped: the real config object cannot drift from the file,
  // and node strips the types itself. If it cannot be evaluated the gate stops
  // rather than guessing a path.
  drizzleConfig = (await import(pathToFileURL(join(root, "drizzle.config.ts")).href)).default;
} catch (error) {
  fail(`drizzle.config.ts: could not be imported (${error.message})`);
}
const out = drizzleConfig?.out;
const schema = drizzleConfig?.schema;
const dialect = drizzleConfig?.dialect;
if (typeof out !== "string" || typeof dialect !== "string" || !schema) {
  fail("drizzle.config.ts: out, schema and dialect are required");
}
const schemaPaths = (Array.isArray(schema) ? schema : [schema]).map((entry) =>
  resolve(root, entry),
);
const committedOut = resolve(root, out);
const migrationsPath = resolve(root, migrationsDir);

// `db:generate` writes where drizzle's `out` points and cf applies what is in
// `drizzle/migrations`: if those disagree, a migration is generated and never
// applied.
if (committedOut !== migrationsPath) {
  problems.push(`drizzle.config.ts: out is ${out}, migrations are applied from ${migrationsDir}`);
}

const sqlFilesIn = (directory) => {
  try {
    return readdirSync(directory, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith(".sql"))
      .map((entry) => entry.name)
      .sort();
  } catch {
    return [];
  }
};

const sqlFiles = sqlFilesIn(migrationsPath);

// Resolve this workspace's installed version, including npm hoisting. Never
// use npx: this offline gate must not fetch a tool from the registry.
const cf = (...args) =>
  spawnSync(process.execPath, [resolveLocalBin("cf", "cf", root), ...args], {
    cwd: root,
    encoding: "utf8",
    // A closed stdin lets cf confirm the apply without prompting.
    stdio: ["ignore", "pipe", "pipe"],
    // No telemetry from a gate that promises to be offline.
    env: { ...process.env, CF_SEND_TELEMETRY: "false" },
  });

const lastLine = (text) =>
  (text ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .pop() ?? "";

// --- Check B: journal and files agree --------------------------------------
function checkJournal() {
  let journal;
  try {
    journal = JSON.parse(readFileSync(join(migrationsPath, "meta/_journal.json"), "utf8"));
  } catch (error) {
    problems.push(`${migrationsDir}/meta/_journal.json: unreadable (${error.message})`);
    return;
  }
  const entries = Array.isArray(journal.entries) ? journal.entries : [];
  if (entries.length === 0) {
    problems.push(`${migrationsDir}/meta/_journal.json: no entries`);
  }
  const tags = new Set(entries.map((entry) => entry.tag));
  for (const [position, entry] of entries.entries()) {
    // A hand-renumbered migration applies in the wrong order.
    if (entry.idx !== position) {
      problems.push(`${entry.tag}: idx is ${entry.idx}, expected ${position}`);
    }
    if (!sqlFiles.includes(`${entry.tag}.sql`)) {
      problems.push(`${entry.tag}: journal entry has no .sql file`);
    }
  }
  for (const file of sqlFiles) {
    if (!tags.has(file.slice(0, -".sql".length))) {
      problems.push(`${file}: no journal entry (run \`npm run db:generate\`)`);
    }
  }
}

// --- Check A: migrations apply to an empty database ------------------------
function checkApply() {
  const tmp = mkdtempSync(join(tmpdir(), "verify-migrations-"));
  try {
    const apply = cf(
      "d1",
      "migrations",
      "apply",
      databaseId,
      "--local",
      "--persist-to",
      tmp,
      "--dir",
      migrationsDir,
    );
    if (apply.status !== 0) {
      // The exit status is the signal, not the wizard's table format.
      problems.push(
        `migrations apply failed (exit ${apply.status ?? "null"}): ${lastLine(apply.stderr) || lastLine(apply.stdout)}`,
      );
      return;
    }
    // Counted from the migrations bookkeeping table: the output of
    // `migrations apply`/`list` is display output, not an API.
    const count = cf(
      "d1",
      "raw",
      databaseId,
      "--local",
      "--persist-to",
      tmp,
      "--sql",
      "SELECT count(*) AS applied FROM d1_migrations;",
    );
    const parsed = parseJsonArray(count.stdout);
    const applied = parsed?.[0]?.results?.rows?.[0]?.[0];
    if (typeof applied !== "number") {
      problems.push(
        `migrations apply: could not count applied migrations (exit ${count.status ?? "null"}): ${lastLine(count.stderr)}`,
      );
    } else if (applied !== sqlFiles.length) {
      problems.push(
        `ama: ${applied} of ${sqlFiles.length} migrations applied to an empty database`,
      );
    }
  } finally {
    // The temp dir must not survive, even on throw.
    rmSync(tmp, { recursive: true, force: true });
  }
}

function parseJsonArray(text) {
  try {
    const value = JSON.parse(text);
    return Array.isArray(value) ? value : null;
  } catch {
    const start = (text ?? "").indexOf("[");
    const end = (text ?? "").lastIndexOf("]");
    if (start < 0 || end <= start) return null;
    try {
      return JSON.parse(text.slice(start, end + 1));
    } catch {
      return null;
    }
  }
}

// --- Check C: schema drift, non-destructively ------------------------------
function checkDrift() {
  const tmp = mkdtempSync(join(tmpdir(), "verify-drift-"));
  try {
    cpSync(migrationsPath, join(tmp, "drizzle"), { recursive: true });
    const before = new Set(sqlFilesIn(join(tmp, "drizzle")));
    // A temp config because this drizzle-kit rejects --config together with
    // --out, and --out on its own mis-joins an absolute path. Same out/schema
    // as drizzle.config.ts, pointed at the copy: `drizzle/` is never written.
    writeFileSync(
      join(tmp, "drizzle.check.config.ts"),
      `export default {\n  dialect: ${JSON.stringify(dialect)},\n  schema: ${JSON.stringify(schemaPaths)},\n  out: "./drizzle",\n};\n`,
    );
    const generate = spawnSync(
      process.execPath,
      [
        resolveLocalBin("drizzle-kit", "drizzle-kit", root),
        "generate",
        "--config",
        "./drizzle.check.config.ts",
      ],
      { cwd: tmp, encoding: "utf8" },
    );
    if (generate.status !== 0) {
      problems.push(
        `drizzle-kit generate failed (exit ${generate.status ?? "null"}): ${lastLine(generate.stderr) || lastLine(generate.stdout)}`,
      );
      return;
    }
    for (const file of sqlFilesIn(join(tmp, "drizzle"))) {
      if (!before.has(file)) {
        problems.push(
          `${file}: schema.ts has changes with no migration (run \`npm run db:generate\`)`,
        );
      }
    }
  } catch (error) {
    problems.push(`${migrationsDir}: drift check could not run (${error.message})`);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

checkJournal();
checkApply();
checkDrift();

if (problems.length > 0) {
  for (const problem of problems) console.error(problem);
  process.exit(1);
}
console.log(
  `ok: ${sqlFiles.length} migration(s) apply to an empty database, journal in sync, no schema drift`,
);
