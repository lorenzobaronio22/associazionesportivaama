#!/usr/bin/env node
/**
 * Every test file must be one vitest actually runs.
 *
 * `test.include` in `vitest.config.ts` is the only thing that decides what
 * runs. A test written anywhere else is discovered by nobody: the suite stays
 * green, the file is never executed, and the only proof it was dead is that
 * nothing failed when it broke. `AGENTS.md` keeps the tests beside the code in
 * worker, under its own `*.test.ts` naming; this walks the tree and checks that
 * against the real config rather than a copy of it.
 *
 * The other half is the pattern itself: an include that matches no file is a
 * suite that runs nothing and exits 0, so that fails too.
 *
 * Dependency-free node ESM, reads the tree only: no git, no network, no writes.
 */
import { readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const TEST_FILE = /\.(?:test|spec)\.[cm]?[jt]sx?$/;
/** Dot folders are tool state and agent skills, not app code. */
const skip = (name) => name === "node_modules" || name === "dist" || name.startsWith(".");

function fail(message) {
  console.error(message);
  process.exit(1);
}

let config;
try {
  // Imported, not scraped: the include list cannot drift from the file vitest
  // runs. Node strips the types itself, as `check-migrations.mjs` does.
  config = (await import(pathToFileURL(join(root, "vitest.config.ts")).href)).default;
} catch (error) {
  fail(`vitest.config.ts: could not be imported (${error.message})`);
}

const raw = config?.test?.include;
const include = Array.isArray(raw) ? raw : typeof raw === "string" ? [raw] : [];
if (include.length === 0) {
  fail("vitest.config.ts: test.include is empty, so no test file can ever run.");
}

/** The glob subset vitest configs use here. Anything else stops the check. */
function matcher(pattern) {
  if (/[{}[\]!()]/.test(pattern)) {
    fail(
      `vitest.config.ts: include pattern ${pattern} uses braces, brackets or negation,\n` +
        "  which this check cannot evaluate. Extend scripts/check-test-layout.mjs before\n" +
        "  relying on it, or the pattern would silently cover nothing.",
    );
  }
  let source = "^";
  for (let i = 0; i < pattern.length; i += 1) {
    const char = pattern[i];
    if (char === "*" && pattern[i + 1] === "*") {
      i += 1;
      if (pattern[i + 1] === "/") {
        i += 1;
        source += "(?:.*/)?";
      } else {
        source += ".*";
      }
    } else if (char === "*") {
      source += "[^/]*";
    } else if (char === "?") {
      source += "[^/]";
    } else {
      source += /[\\^$.*+?()[\]{}|]/.test(char) ? `\\${char}` : char;
    }
  }
  return new RegExp(`${source}$`);
}

const matchers = include.map(matcher);
const candidates = [];

function walk(dir) {
  for (const entry of readdirSync(dir)) {
    if (skip(entry)) continue;
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) walk(path);
    else if (TEST_FILE.test(entry)) candidates.push(relative(root, path));
  }
}

walk(root);

const problems = [];
for (const file of candidates) {
  if (matchers.some((matches) => matches.test(file))) continue;
  problems.push(
    `${file}: no vitest include pattern matches it, so it never runs.\n` +
      `  vitest runs only ${include.join(", ")}. Move the file there, or add its\n` +
      "  directory to test.include in vitest.config.ts: a test nobody runs is worse\n" +
      "  than no test, because the suite goes green.",
  );
}

if (candidates.length === 0) {
  problems.push(
    "no *.test.* or *.spec.* file found anywhere: this check would pass on nothing.\n" +
      "  If tests moved, update test.include in vitest.config.ts and this walk.",
  );
}
for (const [index, pattern] of include.entries()) {
  if (candidates.some((file) => matchers[index].test(file))) continue;
  problems.push(
    `vitest.config.ts: include pattern ${pattern} matches no test file, so it proves nothing.\n` +
      "  Fix the glob or delete the line.",
  );
}

if (problems.length > 0) {
  for (const problem of problems) console.error(problem);
  process.exit(1);
}
console.log(
  `ok: ${candidates.length} test file(s), all matched by ${include.join(", ")}`,
);
