#!/usr/bin/env node
/**
 * Runs one named stage of `npm run verify` and says which stage died.
 *
 * `npm` has no fail-fast primitive that also names the stage, and a bare
 * `a && b && c` chain prints nothing useful when it stops. Dependency-free node
 * ESM so the gate needs nothing installed.
 *
 * Usage: node scripts/run-stage.mjs <name> -- <command> [args...]
 */
import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const argv = process.argv.slice(2);

if (argv[1] !== "--" || argv.length < 3) {
  console.error("usage: node scripts/run-stage.mjs <name> -- <command> [args...]");
  process.exit(2);
}

const name = argv[0];
const [command, ...args] = argv.slice(2);

const result = spawnSync(command, args, { cwd: root, stdio: "inherit" });
// A command that could not be spawned reports status null; never exit(null).
const code = result.status ?? 1;

if (code === 0) {
  console.log(`✓ ${name}`);
  process.exit(0);
}

console.error(`${name} failed (exit ${code})`);
console.error(`verify stopped at: ${name}`);
process.exit(code);
