#!/usr/bin/env node
import { resolve } from "node:path";
import { checkSnapshot, restoreSnapshot } from "../../scripts/local-data.mjs";

const args = process.argv.slice(2);
const files = args.filter(arg => !arg.startsWith("--"));
try {
  if (files.length !== 1 || args.some(arg => arg.startsWith("--") && !["--dev", "--replace"].includes(arg)))
    throw new Error("Use npm run db:check-backup -- <backup> or npm run db:restore -- <backup> --replace. Stop dev before restoring.");
  const file = resolve(files[0]);
  if (args.includes("--dev")) {
    await restoreSnapshot(file, args.includes("--replace"));
  } else {
    console.log(`Validated backup (${Object.keys(checkSnapshot(file)).length} tables).`);
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
