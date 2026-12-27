#!/usr/bin/env node
/**
 * Can a fresh clone typecheck? Fails when a type file named in
 * tsconfig.worker.json's compilerOptions.types is missing from the tree,
 * gitignored, or absent from HEAD. The index is not the question: a file that
 * is staged but never committed reaches no clone, so HEAD is the source of
 * truth here.
 *
 * Dependency-free node ESM: `npm test` runs it through pretest, ahead of
 * Vitest, so the suite is red when a clone could not build the project.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const tsconfig = JSON.parse(readFileSync(resolve(root, "tsconfig.worker.json"), "utf8"));
const entries = (tsconfig.compilerOptions?.types ?? []).filter((entry) => entry.startsWith("."));

// A source tarball or a vendored copy has no index to consult: there, only
// existence can be judged, and a missing .git must never fail the suite.
const git = (...args) => spawnSync("git", args, { cwd: root, encoding: "utf8" });
const inWorkTree = git("rev-parse", "--is-inside-work-tree").stdout?.trim() === "true";
// A fresh `git init` has no HEAD yet: nothing is committed, so nothing can be
// judged, and the gate must not fail there.
const hasHead = git("rev-parse", "--verify", "HEAD").status === 0;
const committed = hasHead
  ? new Set((git("ls-tree", "-r", "--name-only", "HEAD").stdout ?? "").split("\n"))
  : null;

const problems = [];
for (const entry of entries) {
  const file = resolve(root, entry);
  const path = relative(root, file);
  if (!existsSync(file)) {
    problems.push(`${path}: missing`);
  } else if (inWorkTree && git("check-ignore", "-q", "--no-index", path).status === 0) {
    // --no-index: ignore rules do not apply to tracked files, so without it a
    // re-added ignore line would go unnoticed until the next clone.
    problems.push(`${path}: ignored: a fresh clone will not have it`);
  } else if (inWorkTree && committed && !committed.has(path)) {
    problems.push(`${path}: not committed (a fresh clone will not have it)`);
  }
}

if (problems.length > 0) {
  for (const problem of problems) console.error(problem);
  process.exit(1);
}
console.log(`ok: ${entries.length} generated type file(s) present, tracked and not ignored`);
