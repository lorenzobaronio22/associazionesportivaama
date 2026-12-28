#!/usr/bin/env node
/** Offline, read-only: every form D1 migration must be present and immutable. */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const folder = resolve(root, "forms/migrations");
const recorded = JSON.parse(readFileSync(resolve(root, "forms/migrations.checksums.json"), "utf8"));
const actual = readdirSync(folder).filter((name) => name.endsWith(".sql")).sort();
const expected = Object.keys(recorded).sort();
if (actual.length === 0 || JSON.stringify(actual) !== JSON.stringify(expected)) {
  throw new Error(`form migrations differ from recorded names: ${actual.join(", ")} vs ${expected.join(", ")}`);
}
for (const name of actual) {
  const hash = createHash("sha256").update(readFileSync(resolve(folder, name))).digest("hex");
  if (hash !== recorded[name]) throw new Error(`form migration changed: ${name}; add a new numbered migration instead`);
}
console.log(`ok: ${actual.length} form D1 migration(s) present and unchanged`);
