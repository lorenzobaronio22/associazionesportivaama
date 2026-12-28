#!/usr/bin/env node
/**
 * Offline schema gate: the committed migrations must rebuild the database from
 * empty, the journal must agree with the .sql files, and `worker/db/schema.ts`
 * must already be migrated.
 *
 * All three checks run before anything is reported, so one run lists every
 * problem. Everything happens in an OS temp directory: no D1 in `.wrangler/`,
 * no network, no `--remote`. Dependency-free node ESM.
 */
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { resolveLocalBin } from "../../scripts/local-bin.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const problems = [];

/** A path the gate cannot determine is never defaulted: stop and say so. */
function fail(message) {
  console.error(message);
  process.exit(1);
}

/**
 * wrangler.jsonc is JSONC: drop block and `//` line comments and trailing
 * commas, without touching string contents.
 */
function readJsonc(path) {
  let text;
  try {
    text = readFileSync(path, "utf8");
  } catch (error) {
    fail(`wrangler.jsonc: unreadable (${error.message})`);
  }
  let clean = "";
  let inString = false;
  let escaped = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (inString) {
      clean += char;
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') {
      inString = true;
      clean += char;
    } else if (char === "/" && text[i + 1] === "*") {
      while (i < text.length && !(text[i] === "*" && text[i + 1] === "/")) i += 1;
      i += 1;
    } else if (char === "/" && text[i + 1] === "/") {
      // APP_URL is "https://...", so a /\/\/.*$/ sweep would eat the rest of
      // the line and JSON.parse would throw.
      while (i < text.length && text[i] !== "\n") i += 1;
      clean += "\n";
    } else if (char === ",") {
      // JSONC allows a trailing comma; JSON does not.
      let next = i + 1;
      while (next < text.length && /\s/.test(text[next])) next += 1;
      if (text[next] !== "}" && text[next] !== "]") clean += char;
    } else {
      clean += char;
    }
  }
  try {
    return JSON.parse(clean);
  } catch (error) {
    return fail(`wrangler.jsonc: not parseable after stripping comments (${error.message})`);
  }
}

// --- paths, always read from config ----------------------------------------
const d1 = readJsonc(join(root, "wrangler.jsonc")).d1_databases?.[0];
const databaseName = d1?.database_name;
const migrationsDir = d1?.migrations_dir;
if (typeof databaseName !== "string" || typeof migrationsDir !== "string") {
  fail("wrangler.jsonc: d1_databases[0].database_name and migrations_dir are required");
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

// `db:generate` writes where drizzle's `out` points and wrangler applies what
// `migrations_dir` points at: if those disagree, a migration is generated and
// never applied.
if (committedOut !== migrationsPath) {
  problems.push(
    `drizzle.config.ts: out is ${out}, wrangler.jsonc migrations_dir is ${migrationsDir}`,
  );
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
const wrangler = (...args) =>
  spawnSync(process.execPath, [resolveLocalBin("wrangler", "wrangler", root), ...args], {
    cwd: root,
    encoding: "utf8",
    // No telemetry or update traffic from a gate that promises to be offline.
    env: { ...process.env, WRANGLER_SEND_METRICS: "false" },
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
    const apply = wrangler(
      "d1",
      "migrations",
      "apply",
      databaseName,
      "--local",
      "--persist-to",
      tmp,
      // Without --force the confirmation prompt hangs a non-interactive run.
      "--force",
    );
    if (apply.status !== 0) {
      // The exit status is the signal, not the wizard's table format.
      problems.push(
        `migrations apply failed (exit ${apply.status ?? "null"}): ${lastLine(apply.stderr) || lastLine(apply.stdout)}`,
      );
      return;
    }
    // Counted from wrangler's own bookkeeping table with --json: the table
    // printed by `migrations apply`/`list` is display output, not an API.
    const count = wrangler(
      "d1",
      "execute",
      databaseName,
      "--local",
      "--persist-to",
      tmp,
      "--command",
      "SELECT count(*) AS applied FROM d1_migrations;",
      "--json",
    );
    const parsed = parseJsonArray(count.stdout);
    const applied = parsed?.[0]?.results?.[0]?.applied;
    if (typeof applied !== "number") {
      problems.push(
        `migrations apply: could not count applied migrations (exit ${count.status ?? "null"}): ${lastLine(count.stderr)}`,
      );
    } else if (applied !== sqlFiles.length) {
      problems.push(
        `${databaseName}: ${applied} of ${sqlFiles.length} migrations applied to an empty database`,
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
