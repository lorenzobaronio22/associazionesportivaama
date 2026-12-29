import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { resolveLocalBin } from "./local-bin.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const plans = new Map();
function plan(name) {
  if (!plans.has(name)) {
    const result = spawnSync(
      process.execPath,
      [resolveLocalBin("vite-plus", "vp", root), "run", "--dry-run", "--json", name],
      { cwd: root, encoding: "utf8", timeout: 30_000 },
    );
    assert.ifError(result.error);
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
    plans.set(name, JSON.parse(result.stdout).plan[name]);
  }
  return plans.get(name);
}
function tasks(node) {
  return [
    node,
    ...node.steps.flatMap((step) => (step.plan ? Object.values(step.plan).flatMap(tasks) : [])),
  ];
}

test("one dev command starts only the three workspace servers at fixed loopback ports", () => {
  const node = plan("dev");
  const children = node.steps[0].plan;
  assert.deepEqual(Object.keys(children).sort(), ["api#dev", "gest#dev", "project#dev"]);
  for (const [name, port, hostFlag] of [
    ["api", "8787", "--ip"],
    ["gest", "5173", "--host"],
    ["project", "4321", "--host"],
  ]) {
    const args = children[`${name}#dev`].steps[0].args;
    assert.equal(args[args.indexOf("--port") + 1], port);
    assert.equal(args[args.indexOf(hostFlag) + 1], "127.0.0.1");
  }
  assert.ok(children["api#dev"].steps[0].args.includes("LOCAL_API_ORIGIN:http://127.0.0.1:8787"));
  assert.ok(children["gest#dev"].steps[0].args.includes("--strictPort"));
  assert.match(node.steps[0].expandedFrom, /--parallel/);
  const project = JSON.parse(readFileSync(resolve(root, "project/package.json"), "utf8"));
  assert.match(project.scripts.dev, /^ASTRO_DEV_BACKGROUND=0 /);
  assert.match(project.scripts.preview, /^ASTRO_PREVIEW_BACKGROUND=0 /);
});

test("the API builds before the clients that consume its shared rules", () => {
  const node = plan("build");
  assert.equal(node.steps.length, 2);
  assert.deepEqual(Object.keys(node.steps[0].plan), ["api#build"]);
  assert.deepEqual(Object.keys(node.steps[1].plan).sort(), ["gest#build", "project#build"]);
});

test("strict verification never silently becomes the uncommitted worktree gate", () => {
  const strict = tasks(plan("verify")).find((node) => node.package === "api");
  const worktree = tasks(plan("verify:worktree")).find((node) => node.package === "api");
  assert.deepEqual(strict.steps[0].args, ["scripts/verify.mjs"]);
  assert.deepEqual(worktree.steps[0].args, ["scripts/verify.mjs", "--worktree"]);
});

test("dev, build, verification and deployment tasks always execute instead of replaying cache", () => {
  for (const name of [
    "dev",
    "build",
    "verify",
    "verify:worktree",
    "deploy",
    "deploy:migrate",
    "infra:apply",
    "infra:migrate",
    "infra:retire",
  ]) {
    for (const node of tasks(plan(name))) {
      for (const step of node.steps)
        if (step.cache)
          assert.equal(step.cache.status, "disabled", `${name}: ${node.package}#${node.name}`);
    }
  }
});

test("deployment planning retains the existing Cloudflare resource names without uploading", () => {
  const result = spawnSync(process.execPath, ["scripts/deploy.mjs", "--plan"], {
    cwd: root,
    encoding: "utf8",
    timeout: 10_000,
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  assert.match(
    result.stdout,
    /Shared API: Vite\+ \(cd api\/\.wrangler\/production && wrangler deploy --keep-vars --config/,
  );
  assert.match(result.stdout, /Gest assets: Vite\+ \(cd gest && wrangler deploy\).*ama-gest/);
  assert.match(
    result.stdout,
    /Project assets: Vite\+ \(cd project && wrangler deploy\).*ama-projects/,
  );
  assert.match(result.stdout, /No CNAME creation/);
  assert.match(result.stdout, /discovered from Wrangler login/);
  assert.match(result.stdout, /automatic missing-resource provisioning/);
  assert.match(result.stdout, /Never deletes active iam-app/);
  assert.doesNotMatch(result.stdout, /wrangler pages|pages\.dev|rollback/);
  for (const directory of ["api", "gest", "project"]) {
    const manifest = JSON.parse(readFileSync(resolve(root, directory, "package.json"), "utf8"));
    assert.equal(manifest.scripts.deploy, "vp -C .. run deploy");
    assert.equal(manifest.scripts["deploy:upload"], `node ../scripts/upload.mjs ${directory}`);
    if (directory !== "api")
      assert.equal(
        manifest.scripts["verify:assets"],
        `node ../scripts/check-static-worker.mjs ${directory}`,
      );
  }
});
