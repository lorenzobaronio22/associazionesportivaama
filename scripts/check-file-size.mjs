#!/usr/bin/env node
/**
 * File-size ratchet over `worker/**` and `src/**`.
 *
 * A file past a few hundred lines is read in chunks, so an agent edits it
 * without holding it, and the next concept lands in whichever one it opened
 * first. The cap is the check; the table below records the files already over
 * it, by explicit path with the reason, and it may only shrink: a file that is
 * gone or back under the cap fails until its line is deleted.
 *
 * Growth is what this catches, not tidiness. Deleting lines is free (the
 * recorded cap stays, nothing to update); adding them past the cap is not, and
 * the fix is a new module, never a bigger number — a raised cap is a
 * deliberate edit to this file that a reviewer sees.
 *
 * Dependency-free node ESM, reads the tree only: no git, no network, no
 * writes, so it belongs in `npm run verify`.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const LIMIT = 400;

/**
 * Files already over `LIMIT` when the ratchet landed. Explicit paths, never
 * globs, so an exemption cannot quietly cover a file written tomorrow.
 *
 * `limit` is the measured size: the file cannot grow without an edit here.
 */
const EXCEPTIONS = new Map([
  [
    "src/pages/services.tsx",
    { limit: 1079, reason: "services and editions UI in one page; the seam is not decided yet" },
  ],
  ["src/pages/members.tsx", { limit: 874, reason: "member list, form and card panel in one page" }],
  [
    "worker/mcp/server.ts",
    { limit: 724, reason: "one registration block per MCP tool, mostly Zod input schemas" },
  ],
  [
    "worker/domain/members.ts",
    { limit: 644, reason: "memberStore, the single write path for members and their cards" },
  ],
  [
    "worker/domain/catalog.ts",
    { limit: 456, reason: "catalogStore: services and editions share the same rules" },
  ],
  ["worker/domain/participations.ts", { limit: 404, reason: "participationStore, just over the limit" }],
  ["worker/db/auth-schema.ts", { limit: 401, reason: "Better Auth table definitions, one block per table" }],
]);

const problems = [];
/** Every measured file, so the exception table can be checked against reality. */
const sizes = new Map();

/** Writes nothing, reads the tree: deterministic, so `verify` stays offline. */
function measure(dir) {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === "dist") continue;
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) {
      measure(path);
      continue;
    }
    // Tests grow with behaviour by design: a new rule earns a new case, and a
    // cap there would fail the honest change.
    if (!/\.tsx?$/.test(entry) || entry.endsWith(".test.ts")) continue;
    const lines = readFileSync(path, "utf8").split("\n");
    // A trailing newline terminates the last line; it does not start a new one.
    if (lines.at(-1) === "") lines.pop();
    sizes.set(relative(root, path), lines.length);
  }
}

for (const dir of ["worker", "src"]) measure(join(root, dir));

for (const [path, lines] of sizes) {
  const exception = EXCEPTIONS.get(path);
  const limit = exception?.limit ?? LIMIT;
  if (lines <= limit) continue;
  const where = path.startsWith("src/")
    ? "  Split it: move the logic into its own module under src/lib (or a\n" +
      "  component folder under src/components/) and import it back.\n"
    : "  Split it: move one aggregate or rule family into its own module under\n" +
      "  worker/domain/, and keep the store's public methods unchanged.\n";
  problems.push(
    `${path}: ${lines} lines, ` +
      (exception
        ? `but its declared cap is ${limit} (${exception.reason}) and this list only shrinks.\n`
        : `the cap is ${LIMIT} lines.\n`) +
      where +
      "  Raising the number is not the fix.",
  );
}

for (const path of EXCEPTIONS.keys()) {
  const lines = sizes.get(path);
  if (lines === undefined) {
    problems.push(
      `${path}: listed as a size exception but not found (moved or deleted?)\n` +
        "  Delete its entry in scripts/check-file-size.mjs: this list only shrinks.",
    );
  } else if (lines <= LIMIT) {
    // An exemption is earned only while the file is over the cap; below it,
    // the line is doing nothing and the list would stop shrinking.
    problems.push(
      `${path}: ${lines} lines, back under the ${LIMIT}-line cap, but it still has an entry.\n` +
        "  Delete its line in scripts/check-file-size.mjs: this list only shrinks.",
    );
  }
}

if (problems.length > 0) {
  for (const problem of problems) console.error(problem);
  process.exit(1);
}
console.log(`ok: ${sizes.size} source file(s) under ${LIMIT} lines, ${EXCEPTIONS.size} declared exception(s)`);
