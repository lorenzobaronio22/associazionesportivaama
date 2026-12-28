import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";
import { resolveLocalBin } from "./local-bin.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const boundary = "no-restricted-imports";
const fixtures = [
  [
    "API transport rejects direct Drizzle imports",
    "api/worker/routes",
    'export { eq } from "drizzle-orm";',
    boundary,
  ],
  [
    "MCP rejects Drizzle subpaths",
    "api/worker/mcp",
    'export * from "drizzle-orm/sqlite-core";',
    boundary,
  ],
  [
    "API transport rejects database tables",
    "api/worker/routes",
    'export * from "../db/schema";',
    boundary,
  ],
  [
    "API transport rejects auth tables",
    "api/worker/routes",
    'export * from "../db/auth-schema";',
    boundary,
  ],
  [
    "API transport rejects the schema re-export",
    "api/worker/routes",
    'export { schema as tables } from "../db";',
    boundary,
  ],
  [
    "API transport permits createDb",
    "api/worker/routes",
    'export { createDb } from "../db";',
    null,
  ],
  ["domain rejects REST imports", "api/worker/domain", 'export * from "../routes/http";', boundary],
  ["domain rejects MCP imports", "api/worker/domain", 'export * from "../mcp/server";', boundary],
  ["domain rejects the Worker entry", "api/worker/domain", 'export * from "../index";', boundary],
  ["domain rejects auth initialization", "api/worker/domain", 'export * from "../auth";', boundary],
  [
    "client rejects auth handlers",
    "gest/src",
    'export * from "../../../api/worker/auth";',
    boundary,
  ],
  [
    "client rejects database imports",
    "gest/src",
    'export * from "../../../api/worker/db";',
    boundary,
  ],
  [
    "client rejects domain stores",
    "gest/src",
    'export * from "../../../api/worker/domain/members";',
    boundary,
  ],
  [
    "client rejects Vite modifiers on allowed rules",
    "gest/src",
    'export * from "../../../api/worker/domain/member-rules?raw";',
    boundary,
  ],
  [
    "client permits exactly the existing shared rules",
    "gest/src",
    [
      "auth-errors",
      "catalog-fields",
      "catalog-rules",
      "edition-link-rules",
      "member-fields",
      "member-rules",
      "numerator-rules",
      "password-rules",
      "wire",
    ]
      .map((name) => `export * from "../../../api/worker/domain/${name}";`)
      .join("\n"),
    null,
  ],
  [
    "API rejects explicit any",
    "api/worker/domain",
    "export const value: any = 1;",
    "no-explicit-any",
  ],
  ["forms reject explicit any", "api/forms/src", "export const value: any = 1;", "no-explicit-any"],
  ["client rejects explicit any", "gest/src", "export const value: any = 1;", "no-explicit-any"],
  [
    "API rejects unused locals",
    "api/worker/domain",
    "const unused = 1; export {};",
    "no-unused-vars",
  ],
  ["client rejects unused locals", "gest/src", "const unused = 1; export {};", "no-unused-vars"],
  [
    "API catches floating promises with type information",
    "api/worker/domain",
    "Promise.resolve(1); export {};",
    "no-floating-promises",
  ],
  [
    "client catches floating promises with type information",
    "gest/src",
    "Promise.resolve(1); export {};",
    "no-floating-promises",
  ],
  [
    "explicitly ignored promises remain allowed",
    "api/worker/domain",
    "void Promise.resolve(1); export {};",
    null,
  ],
  [
    "underscore parameters remain allowed",
    "gest/src",
    "export function valid(_argument: string) { return 1; }",
    null,
  ],
  [
    "React still rejects conditional Hooks",
    "gest/src",
    'import { useState } from "react"; export function Invalid({ enabled }: { enabled: boolean }) { if (enabled) useState(0); return null; }',
    "rules-of-hooks",
  ],
  [
    "React preserves dependency warnings",
    "gest/src",
    'import { useEffect } from "react"; export function Component({ value }: { value: string }) { useEffect(() => { console.log(value); }, []); return null; }',
    "exhaustive-deps",
    "warning",
  ],
  [
    "the existing effect-state exemption remains allowed",
    "gest/src",
    'import { useEffect, useState } from "react"; export function Component() { const [value, setValue] = useState(0); useEffect(() => { setValue(1); }, []); return value; }',
    null,
  ],
];

const directories = [];
const files = new Map();
const diagnostics = new Map();

// Batch the real CLI calls: this checks all fixtures without launching a
// separate type-aware linter for every assertion. Files live inside the real
// tsconfig/import zones and are removed even when a check fails.
before(() => {
  for (const [name, zone, source] of fixtures) {
    const directory = mkdtempSync(join(root, zone, "ama-tooling-"));
    directories.push(directory);
    const file = join(directory, zone.startsWith("api/") ? "fixture.ts" : "fixture.tsx");
    files.set(name, file);
    writeFileSync(file, source);
  }
  for (const workspace of ["api", "gest", ""]) {
    const cwd = join(root, workspace);
    const selected = fixtures
      .filter(([, zone]) => !workspace || zone.startsWith(`${workspace}/`))
      .map(([name]) => files.get(name));
    const result = spawnSync(
      process.execPath,
      [
        resolveLocalBin("vite-plus", "vp", cwd),
        "lint",
        "-c",
        join(root, "vite.config.ts"),
        "--format=json",
        ...selected,
      ],
      {
        cwd,
        encoding: "utf8",
        timeout: 30_000,
        env: { ...process.env, NO_COLOR: "1" },
      },
    );
    assert.ifError(result.error);
    assert.equal(result.status, 1, `${result.stdout}\n${result.stderr}`);
    const report = JSON.parse(result.stdout);
    assert.equal(report.number_of_files, selected.length, "Every fixture must be linted");
    assert.ok(
      report.diagnostics.every((entry) => entry.filename),
      `${result.stdout}\n${result.stderr}`,
    );
    diagnostics.set(
      workspace,
      report.diagnostics.map((entry) => ({ ...entry, filename: resolve(cwd, entry.filename) })),
    );
  }
});
after(() => {
  for (const directory of directories) rmSync(directory, { recursive: true, force: true });
});

for (const [name, zone, , rule, severity = "error"] of fixtures) {
  test(name, () => {
    for (const workspace of [zone.split("/")[0], ""]) {
      const actual = diagnostics
        .get(workspace)
        .filter((entry) => entry.filename === files.get(name));
      if (rule) {
        assert.ok(
          actual.some((entry) => entry.code.includes(rule) && entry.severity === severity),
          `Expected ${severity} ${rule}: ${JSON.stringify(actual)}`,
        );
        if (severity === "warning")
          assert.ok(
            actual.every((entry) => entry.severity !== "error"),
            JSON.stringify(actual),
          );
      } else {
        assert.deepEqual(actual, [], "Previously allowed code must remain allowed");
      }
    }
  });
}
