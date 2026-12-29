#!/usr/bin/env node
/** One gate for the combined Worker. */
import { spawnSync } from "node:child_process";

const stages = [
  ["typecheck", ["npm", "run", "verify:typecheck"]],
  ["Gest database", ["node", "scripts/check-migrations.mjs"]],
  ["immutable migrations", ["npm", "run", "verify:immutable"]],
  ["lint", ["npm", "run", "lint"]],
  ["file size", ["node", "scripts/check-file-size.mjs"]],
  ["test layout", ["node", "scripts/check-test-layout.mjs"]],
  ["roles", ["node", "scripts/check-readme-vocabulary.mjs"]],
  ["tests", ["npm", "run", "verify:test"]],
  ["build", ["npm", "run", "build"]],
];
for (const [label, argv] of stages) {
  const result = spawnSync(argv[0], argv.slice(1), { stdio: "inherit" });
  if (result.status !== 0) {
    console.error(`verify stopped at: ${label}`);
    process.exit(result.status ?? 1);
  }
  console.log(`✓ ${label}`);
}
