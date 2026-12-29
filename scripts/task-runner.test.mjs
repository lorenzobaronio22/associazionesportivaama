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
  assert.deepEqual(node.steps[0].args, ["scripts/dev-api.mjs", "--check-ports"]);
  const children = node.steps[1].plan;
  assert.deepEqual(Object.keys(children).sort(), ["api#dev", "gest#dev", "project#dev"]);
  for (const [name, port] of [
    ["gest", "5173"],
    ["project", "4321"],
  ]) {
    const args = children[`${name}#dev`].steps[0].args;
    assert.equal(args[args.indexOf("--port") + 1], port);
    assert.equal(args[args.indexOf("--host") + 1], "127.0.0.1");
  }
  // The API address is fixed in its Vite config rather than passed as flags.
  assert.deepEqual(children["api#dev"].steps[0].args, ["../scripts/dev-api.mjs"]);
  assert.match(
    readFileSync(resolve(root, "api/vite.config.ts"), "utf8"),
    /host: "127\.0\.0\.1", port: 8787, strictPort: true/,
  );
  assert.ok(children["gest#dev"].steps[0].args.includes("--strictPort"));
  assert.match(node.steps[1].expandedFrom, /--parallel/);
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

test("dev, build, verification and deployment tasks always execute instead of replaying cache", () => {
  for (const name of ["dev", "build", "verify", "deploy", "infra:apply", "infra:migrate"]) {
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
  assert.match(result.stdout, /One API Worker ama-api: cf deploy --prebuilt/);
  assert.match(result.stdout, /Gest assets: .*ama-gest/);
  assert.match(result.stdout, /Project assets: .*ama-projects/);
  assert.match(result.stdout, /no CNAMEs or Pages/);
  assert.match(result.stdout, /discovered with CLOUDFLARE_API_TOKEN/);
  assert.match(result.stdout, /Provision if absent/);
  assert.doesNotMatch(result.stdout, /legacy|retire|wrangler pages|pages\.dev|rollback/i);
  for (const directory of ["api", "gest", "project"]) {
    const manifest = JSON.parse(readFileSync(resolve(root, directory, "package.json"), "utf8"));
    assert.equal(manifest.scripts.deploy, "vp -C .. run deploy");
    assert.equal(manifest.scripts["deploy:upload"], undefined);
    if (directory !== "api")
      assert.equal(
        manifest.scripts["verify:assets"],
        `node ../scripts/check-static-worker.mjs ${directory}`,
      );
  }
});
