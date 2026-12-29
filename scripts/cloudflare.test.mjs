import assert from "node:assert/strict";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { Cloudflare } from "./cloudflare/client.mjs";
import {
  PRODUCTION_CONFIG,
  ROOT,
  loadInfrastructure,
  readConfig,
  resolvedConfig,
} from "./cloudflare/config.mjs";
import { wranglerCommand } from "./cloudflare/commands.mjs";
import { inventory, provisionPlan, validateInventory } from "./cloudflare/inventory.mjs";
import {
  checkMigrations,
  checkSecrets,
  smokeClient,
  validateBuild,
  waitForSmoke,
} from "./cloudflare/release.mjs";

const infra = loadInfrastructure();
const ACCOUNT = "a".repeat(32);
const ZONE = "b".repeat(32);
const AMA = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";

function state(ready = false) {
  const { model } = infra;
  const workers = [model.api, ...model.clients];
  return {
    account: ACCOUNT,
    zone: { id: ZONE, name: model.zone },
    databases: ready ? [{ name: model.api.database.name, uuid: AMA }] : [],
    queues: ready
      ? model.api.queues.map((queue_name, index) => ({ queue_name, queue_id: `queue${index}` }))
      : [],
    widgets: ready
      ? [{ ...structuredClone(model.turnstile), sitekey: "0x4-public-production-key" }]
      : [],
    consumers: {},
    workers: workers.map((worker) => ({ id: worker.name })),
    domains: workers.map((worker) => ({
      id: `${worker.name}-domain`,
      hostname: worker.hostname,
      service: worker.name,
    })),
    routes: [],
    conflicts: [],
  };
}
function client(fetch) {
  return new Cloudflare({
    env: { CLOUDFLARE_ACCOUNT_ID: ACCOUNT, CLOUDFLARE_API_TOKEN: "test-secret-never-print" },
    fetch,
  });
}
const response = (result, extra = {}, status = 200) =>
  Response.json({ success: status === 200, result, ...extra }, { status });
function fixture(t) {
  const root = mkdtempSync(resolve(tmpdir(), "ama-infrastructure-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

test("one API backend and two script-free asset Workers share the single ama database", () => {
  assert.equal(infra.api.assets, undefined);
  assert.equal(infra.model.api.name, "ama-api");
  assert.equal(infra.model.api.database.name, "ama");
  assert.equal(infra.api.d1_databases.length, 1);
  assert.equal(infra.api.d1_databases[0].binding, "DB");
  for (const app of infra.model.clients) {
    const config = readConfig(resolve(ROOT, app.directory, "wrangler.jsonc"));
    assert.equal(config.main, undefined);
    assert.equal(config.pages_build_output_dir, undefined);
    assert.equal(config.vars, undefined);
    assert.deepEqual(config.routes, [{ pattern: app.hostname, custom_domain: true }]);
    assert.equal(
      config.assets.not_found_handling,
      app.directory === "gest" ? "single-page-application" : "404-page",
    );
  }
});

test("static Worker configuration rejects backend bindings and retired deployment settings", (t) => {
  const root = fixture(t);
  for (const path of [
    "infra/cloudflare.json",
    "api/wrangler.jsonc",
    "gest/wrangler.jsonc",
    "project/wrangler.jsonc",
  ]) {
    mkdirSync(resolve(root, path, ".."), { recursive: true });
    cpSync(resolve(ROOT, path), resolve(root, path));
  }
  const path = resolve(root, "gest/wrangler.jsonc");
  const config = readConfig(path);
  for (const addition of [
    { main: "server.ts" },
    { vars: { SECRET: "no" } },
    { pages_build_output_dir: "dist" },
    { d1_databases: [] },
  ]) {
    writeFileSync(path, JSON.stringify({ ...config, ...addition }));
    assert.throws(() => loadInfrastructure(root), /static Workers/);
  }
});

test("Wrangler runs generated production config from its own directory but uses the API workspace CLI", () => {
  const args = ["deploy", "--config", ".wrangler/production/wrangler.json"];
  const command = wranglerCommand("api", args);
  assert.equal(command.cwd, dirname(PRODUCTION_CONFIG));
  assert.equal(command.args[2], PRODUCTION_CONFIG);
  assert.deepEqual(args, ["deploy", "--config", ".wrangler/production/wrangler.json"]);
  assert.equal(
    wranglerCommand("gest", ["deploy", "--config", "wrangler.jsonc"]).cwd,
    resolve(ROOT, "gest"),
  );
  assert.throws(() => wranglerCommand("other", []), /Unknown Wrangler/);
  assert.throws(() => wranglerCommand("api", ["deploy", "--config"]), /missing/);
});

test("fresh provisioning creates only ama D1, two queues and Turnstile, never Workers", () => {
  validateInventory(infra, state());
  const plan = provisionPlan(infra, state());
  assert.equal(plan.length, 4);
  assert.equal(plan.filter((step) => step.args?.[0] === "d1").length, 1);
  assert.equal(plan.find((step) => step.args?.[0] === "d1").args[2], "ama");
  assert.equal(plan.filter((step) => step.widget).length, 1);
  assert.deepEqual(
    plan.filter((step) => step.args?.[0] === "queues").map((step) => step.args[2]),
    ["ama-form-email-dead", "ama-form-email"],
  );
  assert.ok(plan.every((step) => !step.args?.includes("pages")));
  assert.deepEqual(provisionPlan(infra, state(true)), []);
});

for (const [name, change, message] of [
  [
    "API hostname ownership",
    (s) => {
      s.domains[0].service = "unrelated";
    },
    /Worker owner/,
  ],
  [
    "API DNS hijacking",
    (s) => {
      s.conflicts.push({ hostname: infra.model.api.hostname });
    },
    /Conflicting existing DNS/,
  ],
  [
    "client Worker ownership",
    (s) => {
      s.domains[1].service = "unrelated";
    },
    /Worker owner/,
  ],
  [
    "CNAME at a Worker hostname",
    (s) => {
      s.conflicts.push({ hostname: infra.model.clients[0].hostname });
    },
    /including CNAME/,
  ],
  [
    "broad wildcard Worker route",
    (s) => {
      s.routes.push({ pattern: "*.associazionesportivaama.org/*", script: "other" });
    },
    /Overlapping/,
  ],
  [
    "queue consumer takeover",
    (s) => {
      s.consumers["ama-form-email"] = [{ type: "worker", script_name: "projects-api" }];
    },
    /queue consumer/,
  ],
  [
    "duplicate Turnstile names",
    (s) => {
      s.widgets.push({ ...s.widgets[0] });
    },
    /Turnstile/,
  ],
  [
    "unreviewed Turnstile domains",
    (s) => {
      s.widgets[0].domains.push("localhost");
    },
    /Turnstile/,
  ],
]) {
  test(`preflight rejects ${name} before any mutation`, () => {
    const current = state(true);
    change(current);
    assert.throws(() => validateInventory(infra, current), message);
  });
}

test("preflight accepts the API Worker's own existing queue consumer", () => {
  for (const consumer of [
    { type: "worker", script: "ama-api" },
    { type: "worker", script_name: "ama-api" },
  ]) {
    const current = state(true);
    current.consumers["ama-form-email"] = [consumer];
    assert.doesNotThrow(() => validateInventory(infra, current));
  }
  const current = state(true);
  current.consumers["ama-form-email"] = [
    { type: "worker", script: "ama-api" },
    { type: "worker", script: "ama-api" },
  ];
  assert.throws(() => validateInventory(infra, current), /queue consumer/);
});

test("resolved API configuration changes only the ama database ID and path resolution", () => {
  const before = structuredClone(infra.api);
  const config = resolvedConfig(infra, AMA);
  assert.deepEqual(infra.api, before);
  assert.equal(config.d1_databases.length, 1);
  assert.equal(config.d1_databases[0].database_id, AMA);
  assert.equal(config.main, resolve(ROOT, "api/src/index.ts"));
  assert.equal(
    resolve(dirname(PRODUCTION_CONFIG), config.tsconfig),
    resolve(ROOT, "api/tsconfig.worker.json"),
  );
  const temporaryConfig = resolve(ROOT, ".verification/static-workers/api-dryrun.json");
  assert.equal(
    resolve(dirname(temporaryConfig), resolvedConfig(infra, AMA, temporaryConfig).tsconfig),
    resolve(ROOT, "api/tsconfig.worker.json"),
  );
  assert.equal(config.d1_databases[0].migrations_dir, resolve(ROOT, "api/drizzle/migrations"));
  assert.deepEqual(config.vars, before.vars);
  assert.throws(() => resolvedConfig(infra, "REPLACE_WITH_AMA_DATABASE_ID"), /real ama D1/);
});

test("production builds reject dummy/different widgets, local APIs and backend artifacts", (t) => {
  const root = fixture(t);
  mkdirSync(resolve(root, "gest/dist/assets"), { recursive: true });
  mkdirSync(resolve(root, "project/dist/trasformazioni-in-movimento"), { recursive: true });
  const origin = `https://${infra.model.api.hostname}`;
  const script = resolve(root, "gest/dist/assets/app.js");
  const html = resolve(root, "project/dist/trasformazioni-in-movimento/index.html");
  writeFileSync(script, `export const api = "${origin}";`);
  const markup = (key) =>
    `<form action="${origin}/api/forms/trasformazioni-in-movimento"><div data-sitekey="${key}"></div></form>`;
  writeFileSync(html, markup("0x4-production-key"));
  const built = { ...infra, root };
  assert.doesNotThrow(() => validateBuild(built, {}));
  assert.throws(
    () => validateBuild(built, { PUBLIC_TURNSTILE_SITE_KEY: "different" }),
    /different Turnstile/,
  );
  writeFileSync(html, markup("1x00000000000000000000AA"));
  assert.throws(() => validateBuild(built, {}), /dummy key/);
  writeFileSync(html, markup("0x4-production-key"));
  writeFileSync(script, `export const api = "${origin}"; const local = "http://127.0.0.1:8787";`);
  assert.throws(() => validateBuild(built, {}), /production API/);
  writeFileSync(script, `export const api = "${origin}";`);
  writeFileSync(resolve(root, "gest/dist/_worker.js"), "export default {};");
  assert.throws(() => validateBuild(built, {}), /backend artifacts/);
});

test("Cloudflare pagination honors server-clamped pages and total_count", async () => {
  let calls = 0;
  const cf = client(async (url, options) => {
    assert.equal(options.method, "GET");
    assert.equal(options.headers.Authorization, "Bearer test-secret-never-print");
    const page = Number(new URL(url).searchParams.get("page"));
    calls += 1;
    return response(page === 1 ? [1, 2] : [3], {
      result_info: { page, per_page: 2, total_count: 3 },
    });
  });
  assert.deepEqual(await cf.list("/zones"), [1, 2, 3]);
  assert.equal(calls, 2);
});

test("Cloudflare errors never echo token values or provider response messages", async () => {
  const cf = client(async () =>
    response(
      null,
      { errors: [{ code: 1000, message: "test-secret-never-print private-email@example.test" }] },
      403,
    ),
  );
  await assert.rejects(
    cf.get("/zones"),
    (error) =>
      !error.message.includes("test-secret") &&
      !error.message.includes("private-email") &&
      error.message.includes("codes 1000"),
  );
});

test("ambiguous mutations run once and require inspection", async () => {
  let calls = 0;
  const cf = client(async () => {
    calls += 1;
    throw new Error("test-secret-never-print");
  });
  await assert.rejects(
    cf.mutate("POST", "/zones", { secret: "not-for-output" }),
    /Inspect the remote state/,
  );
  assert.equal(calls, 1);
});

test("invalid accounts, missing tokens, redirects and invalid API paths fail closed", async () => {
  assert.throws(() => new Cloudflare({ env: {} }), /ACCOUNT_ID/);
  assert.throws(() => new Cloudflare({ env: { CLOUDFLARE_ACCOUNT_ID: ACCOUNT } }), /API_TOKEN/);
  const cf = client(async (_url, options) => {
    assert.equal(options.redirect, "error");
    return response([]);
  });
  await assert.rejects(cf.get("//evil.example"), /Invalid/);
  await assert.rejects(cf.get("/zones/../other"), /Invalid/);
  assert.deepEqual(await cf.get("/zones"), []);
});

test("missing Worker secrets produce names and instructions only", async () => {
  const cf = { accountPath: (p) => p, get: async () => [], mutate: async () => {} };
  await assert.rejects(
    checkSecrets(cf, infra, AMA),
    /BETTER_AUTH_SECRET.*RESEND_API_KEY.*TURNSTILE_SECRET_KEY.*ALLOWED_EMAILS/,
  );
});

test("checkSecrets verifies the ama DB binding and rejects local-only bindings", async () => {
  const names = infra.model.api.required_secrets.map((name) => ({
    name,
    type: "secret_text",
  }));
  const bindings = [
    { name: "DB", type: "d1", id: AMA },
    { name: "LOCAL_API_ORIGIN", type: "plain_text", text: "http://127.0.0.1:8787" },
  ];
  const cf = {
    accountPath: (p) => p,
    get: async (path) => (path.endsWith("/secrets") ? names : { bindings }),
  };
  for (const name of ["LOCAL_API_ORIGIN", "LOCAL_EMAIL_ORIGIN"]) {
    bindings[1].name = name;
    await assert.rejects(checkSecrets(cf, infra, AMA), /LOCAL_/);
  }
  bindings.pop();
  await assert.doesNotReject(checkSecrets(cf, infra, AMA));
  await assert.rejects(
    checkSecrets(cf, infra, "cccccccc-cccc-cccc-cccc-cccccccccccc"),
    /DB binding/,
  );
});

test("production schema preflight reads only the ama migration names", async () => {
  const queried = [];
  const cf = {
    accountPath: (p) => p,
    mutate: async (method, path, body) => {
      queried.push({ method, path, body });
      return [
        {
          success: true,
          results: readdirSync(resolve(ROOT, "api/drizzle/migrations"))
            .filter((name) => name.endsWith(".sql"))
            .map((name) => ({ name })),
        },
      ];
    },
  };
  await checkMigrations(cf, infra, AMA);
  assert.equal(queried.length, 1);
  assert.equal(queried[0].path, `/d1/database/${AMA}/query`);
  assert.equal(queried[0].body.sql, "SELECT name FROM d1_migrations ORDER BY name;");
});

test("static Worker smoke checks request only real custom domains and retain project 404 behavior", async () => {
  const paths = [];
  for (const app of infra.model.clients)
    await smokeClient(app, async (url) => {
      const target = new URL(url);
      paths.push(target);
      if (target.pathname === "/ama-deployment-unknown-route")
        return new Response("404", { status: 404 });
      return new Response(
        app.directory === "gest" ? "Gest · Gestione associazione" : "Trasformazioni",
      );
    });
  assert.ok(paths.every((url) => infra.model.clients.some((app) => app.hostname === url.hostname)));
});

test("propagation smoke retries only the checks, then returns a maintenance recovery instruction", async () => {
  let time = 0;
  let calls = 0;
  await assert.rejects(
    waitForSmoke(
      async () => {
        calls += 1;
        throw new Error("pending");
      },
      {
        timeout: 4000,
        now: () => time,
        sleep: async (ms) => {
          time += ms;
        },
      },
    ),
    /inspect before retrying/,
  );
  assert.equal(calls, 2);
});

for (const [file, args, message] of [
  ["scripts/cloudflare.mjs", ["provision"], /require --apply/],
  ["scripts/cloudflare.mjs", ["migrate"], /require --apply/],
  ["scripts/cloudflare.mjs", ["rollback", "--apply"], /Use inspect/],
  ["scripts/deploy.mjs", ["--migrate"], /cannot be skipped/],
  ["scripts/deploy.mjs", ["--worktree"], /cannot be skipped/],
]) {
  test(`unsafe invocation is refused: ${file} ${args.join(" ")}`, () => {
    const result = spawnSync(process.execPath, [file, ...args], {
      cwd: ROOT,
      encoding: "utf8",
      env: { ...process.env, CLOUDFLARE_ACCOUNT_ID: "", CLOUDFLARE_API_TOKEN: "" },
    });
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.match(result.stderr, message);
  });
}
