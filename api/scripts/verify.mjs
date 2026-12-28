#!/usr/bin/env node
/** One gate for the combined Worker; --worktree skips only the commit guard. */
import { spawnSync } from "node:child_process";

const worktree = process.argv.includes("--worktree");
const stages = [
  ...(!worktree ? [["tracked types", ["node", "scripts/check-generated-types.mjs"]]] : []),
  ["typecheck", ["npm", "run", "verify:typecheck"]],
  ["generated types", ["npm", "run", "verify:generated"]],
  ["Gest database", ["node", "scripts/check-migrations.mjs"]],
  ["immutable migrations", ["npm", "run", "verify:immutable"]],
  ["lint", ["npm", "run", "lint"]],
  ["file size", ["node", "scripts/check-file-size.mjs"]],
  ["test layout", ["node", "scripts/check-test-layout.mjs"]],
  ["roles", ["node", "scripts/check-readme-vocabulary.mjs"]],
  ["tests", ["npm", "run", "verify:test"]],
  ["build", ["npm", "run", "build"]],
];
if (worktree)
  console.log("worktree check: generated types must be committed before the full gate can pass");
for (const [label, argv] of stages) {
  const result = spawnSync(argv[0], argv.slice(1), {
    stdio: "inherit",
    env: { ...process.env, WRANGLER_SEND_METRICS: "false" },
  });
  if (result.status !== 0) {
    console.error(`verify stopped at: ${label}`);
    process.exit(result.status ?? 1);
  }
  console.log(`✓ ${label}`);
}
