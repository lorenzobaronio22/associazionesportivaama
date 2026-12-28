import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { resolveLocalBin } from "./local-bin.mjs";

function fixture(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "ama-local-bin-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, "api"));
  writeFileSync(join(root, "package.json"), '{"private":true}');
  writeFileSync(join(root, "api/package.json"), '{"private":true}');
  return root;
}

function install(root, extra = {}) {
  const directory = join(root, "node_modules/tool");
  mkdirSync(directory, { recursive: true });
  writeFileSync(
    join(directory, "package.json"),
    JSON.stringify({ name: "tool", main: "index.js", bin: { tool: "cli.js" }, ...extra }),
  );
  writeFileSync(join(directory, "index.js"), "");
  writeFileSync(join(directory, "cli.js"), "");
  return join(directory, "cli.js");
}

test("a workspace resolves a hoisted CLI", (t) => {
  const root = fixture(t);
  const bin = install(root);
  assert.equal(resolveLocalBin("tool", "tool", join(root, "api")), bin);
});

test("a workspace-local CLI wins over the hoisted version", (t) => {
  const root = fixture(t);
  install(root);
  const local = install(join(root, "api"));
  assert.equal(resolveLocalBin("tool", "tool", join(root, "api")), local);
});

test("a hidden package.json is found through the public entry", (t) => {
  const root = fixture(t);
  const bin = install(root, { exports: { ".": "./index.js" } });
  assert.equal(resolveLocalBin("tool", "tool", join(root, "api")), bin);
});

test("string bin manifests are supported", (t) => {
  const root = fixture(t);
  const bin = install(root, { bin: "cli.js" });
  assert.equal(resolveLocalBin("tool", "tool", join(root, "api")), bin);
});

test("missing packages fail instead of fetching a binary", (t) => {
  const root = fixture(t);
  assert.throws(
    () => resolveLocalBin("missing-ama-tool", "missing-ama-tool", join(root, "api")),
    /Cannot find module/,
  );
});

test("an unknown or missing executable fails closed", (t) => {
  const root = fixture(t);
  const bin = install(root);
  assert.throws(() => resolveLocalBin("tool", "unknown", join(root, "api")), /does not expose/);
  rmSync(bin);
  assert.throws(() => resolveLocalBin("tool", "tool", join(root, "api")), /CLI is missing/);
});
