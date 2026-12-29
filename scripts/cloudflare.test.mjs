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
import { acquireLock } from "./cloudflare/lock.mjs";
import { wranglerCommand } from "./cloudflare/commands.mjs";
import { inventory, provisionPlan, validateInventory } from "./cloudflare/inventory.mjs";
import {
  checkMigrations,
  checkSecrets,
  smokeClient,
  validateBuild,
  waitForSmoke,
} from "./cloudflare/release.mjs";
import {
  PRESERVED_DATA_TABLES,
  deleteLegacyData,
  detachAndDeleteLegacyWorkers,
  legacyWorkerPlan,
  verifyDatabaseCounts,
  verifyLegacySnapshotCounts,
  verifyPreservedData,
} from "./cloudflare/migration.mjs";

const infra = loadInfrastructure();
const ACCOUNT = "a".repeat(32);
const ZONE = "b".repeat(32);
const AMA = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
const LEGACY_IAM_DB = "cccccccc-cccc-cccc-cccc-cccccccccccc";

function state(ready = false, legacy = false) {
  const { model } = infra;
  const workers = [model.api, ...model.clients];
  return {
    account: ACCOUNT,
    zone: { id: ZONE, name: model.zone },
    databases: ready
      ? [{ name: model.api.database.name, uuid: AMA }]
      : legacy
        ? [{ name: "iam-app", uuid: LEGACY_IAM_DB }]
        : [],
    queues: ready
      ? model.api.queues.map((queue_name, index) => ({ queue_name, queue_id: `queue${index}` }))
      : [],
    widgets: ready
      ? [{ ...structuredClone(model.turnstile), sitekey: "0x4-public-production-key" }]
      : [],
    consumers: {},
    workers: [
      ...workers.map((worker) => worker.name),
      ...(legacy ? model.legacy.workers : []),
    ].map((id) => ({ id })),
    domains: workers.map((worker) => ({
      id: `${worker.name}-domain`,
      hostname: worker.hostname,
      service: legacy ? model.legacy.workers[worker.directory === "gest" ? 0 : worker.directory === "project" ? 1 : 0] : worker.name,
    })),
    routes: legacy
      ? [
          {
            id: "old-route",
            pattern: `${model.clients[1].hostname}/api/*`,
            script: "projects-api",
          },
        ]
      : [],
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

test("fresh provisioning creates only ama D1, two queues and Turnstile, never Workers or legacy resources", () => {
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
  current.consumers["ama-form-email"] = [{ type: "worker", script: "ama-api" }, { type: "worker", script: "ama-api" }];
  assert.throws(() => validateInventory(infra, current), /queue consumer/);
});

test("legacy owners are accepted only when explicitly permitted for preparation", () => {
  const current = state(true, true);
  assert.throws(() => validateInventory(infra, current), /Worker owner/);
  assert.doesNotThrow(() => validateInventory(infra, current, { permitLegacy: true }));
  current.routes[0].script = "unrelated";
  assert.throws(() => validateInventory(infra, current, { permitLegacy: true }), /Overlapping/);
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

test("production builds reject dummy/different widgets, local APIs and retired backend artifacts", (t) => {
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
  writeFileSync(resolve(root, "gest/dist/_redirects"), "/api/* https://old.example/api/:splat 307");
  assert.throws(() => validateBuild(built, {}), /retired static/);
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

test("checkSecrets verifies the ama DB binding and rejects LOCAL_API_ORIGIN", async () => {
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
  await assert.rejects(checkSecrets(cf, infra, AMA), /LOCAL_API_ORIGIN/);
  bindings.pop();
  assert.doesNotThrow(() => checkSecrets(cf, infra, AMA));
  await assert.rejects(checkSecrets(cf, infra, LEGACY_IAM_DB), /DB binding/);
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

test("database count verification checks every table and foreign keys", async () => {
  const queries = [];
  const cf = {
    accountPath: (p) => p,
    mutate: async (_method, path, body) => {
      queries.push({ path, sql: body.sql });
      if (body.sql === "PRAGMA foreign_key_check;")
        return [{ success: true, results: [] }];
      const table = /FROM "([a-z_]+)"/.exec(body.sql)[1];
      return [{ success: true, results: [{ n: table === "members" ? 2 : 1 }] }];
    },
  };
  const counts = await verifyDatabaseCounts(cf, AMA, { members: 2, form_requests: 1 });
  assert.deepEqual(counts, { members: 2, form_requests: 1 });
  assert.equal(queries.length, 3);
  await assert.rejects(
    verifyDatabaseCounts(cf, AMA, { members: 3 }),
    /expected 3, got 2/,
  );
});

test("preserved data verification allows extra rows and ignores auth tables", async () => {
  const counts = Object.fromEntries(PRESERVED_DATA_TABLES.map((table) => [table, 2]));
  const queries = [];
  let memberRows = 5;
  const cf = {
    accountPath: (p) => p,
    mutate: async (_method, path, body) => {
      queries.push(body.sql);
      if (body.sql === "PRAGMA foreign_key_check;")
        return [{ success: true, results: [] }];
      const table = /FROM "([a-z_]+)"/.exec(body.sql)[1];
      return [{ success: true, results: [{ n: table === "members" ? memberRows : 3 }] }];
    },
  };
  const actual = await verifyPreservedData(cf, AMA, counts);
  assert.equal(actual.members, 5);
  assert.ok(queries.every((sql) => !/"(?:jwks|session|verification|oauth_)/.test(sql)));
  memberRows = 1;
  await assert.rejects(verifyPreservedData(cf, AMA, counts), /expected at least 2, got 1/);
  const { members, ...missing } = counts;
  await assert.rejects(
    verifyPreservedData(cf, AMA, missing),
    /does not include preserved table members/,
  );
});

test("legacy snapshot verification compares every table with the live old databases", async () => {
  const FORMS = "dddddddd-dddd-dddd-dddd-dddddddddddd";
  const current = state(true, true);
  current.databases.push({ name: "iam-app", uuid: LEGACY_IAM_DB });
  current.databases.push({ name: "projects-form-requests", uuid: FORMS });
  const queries = [];
  const cf = {
    accountPath: (p) => p,
    mutate: async (_method, path, body) => {
      queries.push({ path, sql: body.sql });
      const table = /FROM "([a-z_]+)"/.exec(body.sql)[1];
      const expectedDatabase = table === "form_requests" ? FORMS : LEGACY_IAM_DB;
      assert.ok(path.includes(expectedDatabase));
      return [{ success: true, results: [{ n: table === "members" ? 2 : 1 }] }];
    },
  };
  assert.deepEqual(
    await verifyLegacySnapshotCounts(cf, infra, current, { members: 2, form_requests: 1 }),
    { "iam-app": LEGACY_IAM_DB, "projects-form-requests": FORMS },
  );
  assert.equal(queries.length, 2);
  await assert.rejects(
    verifyLegacySnapshotCounts(cf, infra, current, { members: 5, form_requests: 1 }),
    /Snapshot is stale for members/,
  );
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

class RoutingCloudflare {
  constructor(current) {
    this.account = ACCOUNT;
    this.current = structuredClone(current);
    this.mutations = [];
    this.commands = [];
    this.rowCounts = {};
  }
  accountPath(path) {
    return `/accounts/${ACCOUNT}${path}`;
  }
  deploymentEnv() {
    return { CLOUDFLARE_ACCOUNT_ID: ACCOUNT, CLOUDFLARE_API_TOKEN: "test" };
  }
  async list(path) {
    if (path === "/zones") return [this.current.zone];
    if (path.endsWith("/workers/domains")) return structuredClone(this.current.domains);
    if (path.endsWith("/workers/routes")) return structuredClone(this.current.routes);
    if (path.endsWith("/workers/scripts")) return structuredClone(this.current.workers);
    if (path.endsWith("/d1/database")) return structuredClone(this.current.databases);
    if (path.endsWith("/queues")) return structuredClone(this.current.queues);
    if (path.endsWith("/consumers")) return [];
    if (path.endsWith("/challenges/widgets")) return structuredClone(this.current.widgets);
    throw new Error(`Unexpected fake list: ${path}`);
  }
  async get(path) {
    if (path.endsWith("/settings")) return { bindings: [] };
    if (path.endsWith("/secrets")) return [];
    throw new Error(`Unexpected fake get: ${path}`);
  }
  async mutate(method, path, body) {
    this.mutations.push({ method, path });
    if (path.endsWith("/query")) {
      if (body.sql === "PRAGMA foreign_key_check;")
        return [{ success: true, results: [] }];
      const table = /FROM "([a-z_]+)"/.exec(body.sql)?.[1];
      return [{ success: true, results: [{ n: this.rowCounts[table] ?? 0 }] }];
    }
    const id = path.split("/").at(-1);
    if (path.includes("/workers/routes/"))
      this.current.routes = this.current.routes.filter((route) => route.id !== id);
    if (path.includes("/workers/domains/"))
      this.current.domains = this.current.domains.filter((domain) => domain.id !== id);
  }
  run = (step) => {
    this.commands.push(step.args);
  };
}

test("legacy Worker retirement detaches only legacy domains/routes and deletes only legacy Workers", async () => {
  const current = state(true, true);
  const cf = new RoutingCloudflare(current);
  const removed = await detachAndDeleteLegacyWorkers(cf, infra, cf.current, cf.run);
  assert.deepEqual(removed.workers.sort(), ["iam-app", "projects-api", "projects-site"]);
  assert.equal(removed.domains.length, 3);
  assert.equal(removed.routes.length, 1);
  assert.ok(
    cf.mutations.every(
      (entry) =>
        entry.method === "DELETE" && /\/workers\/(?:routes|domains)\//.test(entry.path),
    ),
  );
  assert.deepEqual(
    cf.commands.map((args) => args),
    ["iam-app", "projects-site", "projects-api"].map((name) => ["delete", name]),
  );
  // Every legacy Custom Domain is freed; databases and queues are never mutated.
  assert.equal(cf.current.domains.length, 0);
  assert.equal(cf.current.routes.length, 0);
});

test("legacy Worker retirement refuses another Worker's service binding", async () => {
  const current = state(true, true);
  const cf = new RoutingCloudflare(current);
  cf.get = async () => ({ bindings: [{ type: "service", service: "projects-api" }] });
  await assert.rejects(legacyWorkerPlan(cf, infra, current), /service binding/);
  assert.equal(cf.mutations.length, 0);
});

test("legacy data deletion requires a verified receipt, new Workers and no legacy routing", async () => {
  const FORMS = "dddddddd-dddd-dddd-dddd-dddddddddddd";
  const current = state(true);
  current.databases.push({ name: "iam-app", uuid: LEGACY_IAM_DB });
  current.databases.push({ name: "projects-form-requests", uuid: FORMS });
  current.queues.push({ queue_name: "projects-form-email", queue_id: "old-q" });
  current.queues.push({ queue_name: "projects-form-email-dead", queue_id: "old-qd" });
  const preserved = Object.fromEntries(PRESERVED_DATA_TABLES.map((table) => [table, 2]));
  const receipt = {
    verified: true,
    account: ACCOUNT,
    database: AMA,
    legacy: { "iam-app": LEGACY_IAM_DB, "projects-form-requests": FORMS },
    counts: { ...preserved, jwks: 1, session: 5, oauth_access_token: 3 },
  };
  const cf = new RoutingCloudflare(current);
  // Normal app use grows preserved tables and changes or clears auth rows.
  cf.rowCounts = { ...preserved, members: 5, form_requests: 3, jwks: 0, session: 8 };
  const removed = await deleteLegacyData(cf, infra, current, receipt);
  assert.deepEqual(removed.databases.sort(), ["iam-app", "projects-form-requests"]);
  assert.deepEqual(removed.queues.sort(), ["projects-form-email", "projects-form-email-dead"]);
  const deletes = cf.mutations.filter((entry) => entry.method === "DELETE");
  assert.ok(
    deletes.length === 4 &&
      deletes.every(
        (entry) => /\/d1\/database\/|\/queues\//.test(entry.path) && !entry.path.includes(AMA),
      ),
  );
  for (const bad of [
    null,
    { verified: false, account: ACCOUNT, database: AMA, counts: {} },
    { verified: true, account: "other", database: AMA, counts: {} },
    { verified: true, account: ACCOUNT, database: LEGACY_IAM_DB, counts: {} },
    { ...receipt, legacy: { "iam-app": "other", "projects-form-requests": FORMS } },
  ])
    await assert.rejects(deleteLegacyData(cf, infra, current, bad), /receipt|DATA/);
  cf.rowCounts = { ...preserved, members: 1 };
  await assert.rejects(deleteLegacyData(cf, infra, current, receipt), /expected at least 2, got 1/);
  cf.rowCounts = { ...preserved };
  current.domains.push({ id: "legacy-domain", hostname: "old.example", service: "iam-app" });
  await assert.rejects(deleteLegacyData(cf, infra, current, receipt), /Custom Domain|legacy/);
  current.domains.pop();
  current.workers.push({ id: "iam-app" });
  await assert.rejects(deleteLegacyData(cf, infra, current, receipt), /Legacy Workers still exist/);
  current.workers = current.workers.filter((worker) => worker.id !== "iam-app");
  cf.list = async (path) =>
    path.endsWith("/consumers") ? [{ script_name: "other" }] : [];
  await assert.rejects(deleteLegacyData(cf, infra, current, receipt), /still has a consumer/);
});

test("operation locks reject concurrent or interrupted remote operations", (t) => {
  const directory = fixture(t);
  const unlock = acquireLock("deploy", directory);
  assert.throws(() => acquireLock("infra:apply", directory), /lock exists/);
  unlock();
  assert.doesNotThrow(() => acquireLock("retire-workers", directory)());
  writeFileSync(resolve(directory, "operation.json"), '{"pid":999999}');
  assert.throws(() => acquireLock("deploy", directory), /interrupted lock/);
});

for (const [file, args, message] of [
  ["scripts/cloudflare.mjs", ["provision"], /require --apply/],
  ["scripts/cloudflare.mjs", ["retire-workers", "--apply"], /confirm=retire-legacy-workers/],
  ["scripts/cloudflare.mjs", ["retire-data", "--apply"], /confirm=delete-legacy-data/],
  ["scripts/cloudflare.mjs", ["rollback", "--apply"], /Use plan/],
  ["scripts/upload.mjs", ["api"], /root npm run deploy/],
  ["scripts/deploy.mjs", ["--migrate"], /cannot be skipped/],
  ["scripts/deploy.mjs", ["--worktree"], /cannot be skipped/],
]) {
  test(`unsafe or retired invocation is refused: ${file} ${args.join(" ")}`, () => {
    const result = spawnSync(process.execPath, [file, ...args], {
      cwd: ROOT,
      encoding: "utf8",
      env: {
        ...process.env,
        CLOUDFLARE_ACCOUNT_ID: "",
        CLOUDFLARE_API_TOKEN: "",
        AMA_VERIFIED_DEPLOYMENT: "",
      },
    });
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.match(result.stderr, message);
  });
}
