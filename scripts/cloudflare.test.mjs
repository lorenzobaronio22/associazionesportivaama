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
import { provisionPlan, validateInventory } from "./cloudflare/inventory.mjs";
import {
  activeRelease,
  checkMigrations,
  checkSecrets,
  smokeClient,
  validateBuild,
  validateReceipt,
  waitForSmoke,
} from "./cloudflare/release.mjs";
import { detachForMigration, legacyLayout, retirementPlan } from "./cloudflare/migration.mjs";

const infra = loadInfrastructure();
const ACCOUNT = "a".repeat(32);
const ZONE = "b".repeat(32);
const REQUESTS = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
function state(ready = false, legacy = false) {
  const { model } = infra;
  const layout = legacyLayout(infra);
  const workers = [model.api, ...model.clients];
  return {
    account: ACCOUNT,
    zone: { id: ZONE, name: model.zone },
    databases: [
      { name: "iam-app", uuid: model.api.management_database.id },
      ...(ready ? [{ name: model.api.requests_database, uuid: REQUESTS }] : []),
    ],
    queues: ready
      ? model.api.queues.map((queue_name, index) => ({ queue_name, queue_id: `queue${index}` }))
      : [],
    widgets: ready
      ? [{ ...structuredClone(model.turnstile), sitekey: "0x4-public-production-key" }]
      : [],
    consumers: {},
    workers: [...workers.map((worker) => worker.name), ...layout.names].map((id) => ({ id })),
    domains: workers.map((worker) => ({
      id: `${worker.name}-domain`,
      hostname: worker.hostname,
      service: legacy && worker.directory !== "api" ? layout.owners[worker.hostname] : worker.name,
    })),
    routes: legacy ? [{ id: "old-route", ...layout.routes[0] }] : [],
    dns: Object.fromEntries(
      workers.map((worker) => [
        worker.hostname,
        [
          {
            id: `${worker.name}-dns`,
            name: worker.hostname,
            type: "AAAA",
            content: "100::",
            proxied: true,
            ttl: 1,
          },
        ],
      ]),
    ),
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

test("one API backend and two script-free asset Workers use Custom Domains with correct fallbacks", () => {
  assert.equal(infra.api.assets, undefined);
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

test("fresh provisioning creates only form D1, two queues and Turnstile, never client backends or management D1", () => {
  validateInventory(infra, state());
  const plan = provisionPlan(infra, state());
  assert.equal(plan.length, 4);
  assert.equal(plan.filter((step) => step.args?.[0] === "d1").length, 1);
  assert.equal(plan.find((step) => step.args?.[0] === "d1").args[2], "projects-form-requests");
  assert.equal(plan.filter((step) => step.widget).length, 1);
  assert.ok(plan.every((step) => !step.args?.includes("pages")));
  assert.deepEqual(provisionPlan(infra, state(true)), []);
});

for (const [name, change, message] of [
  [
    "management database replacement",
    (s) => {
      s.databases[0].uuid = REQUESTS;
    },
    /management D1/,
  ],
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
      s.domains = s.domains.slice(1);
    },
    /Unrecognized DNS/,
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
      s.dns[infra.model.clients[0].hostname][0].type = "CNAME";
    },
    /CNAME blocks/,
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
      s.consumers["projects-form-email"] = [{ type: "worker", script_name: "projects-api" }];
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

test("only the explicit first-migration mode accepts the known old domain/route owners", () => {
  const current = state(true, true);
  assert.throws(() => validateInventory(infra, current), /deploy:migrate/);
  assert.doesNotThrow(() => validateInventory(infra, current, legacyLayout(infra)));
  current.routes[0].script = "unrelated";
  assert.throws(() => validateInventory(infra, current, legacyLayout(infra)), /Overlapping/);
});

test("resolved API configuration changes only the form ID and path resolution, never source vars or management identity", () => {
  const before = structuredClone(infra.api);
  const config = resolvedConfig(infra, REQUESTS);
  assert.deepEqual(infra.api, before);
  assert.equal(config.d1_databases[0].database_id, infra.model.api.management_database.id);
  assert.equal(config.d1_databases[1].database_id, REQUESTS);
  assert.equal(config.main, resolve(ROOT, "api/src/index.ts"));
  assert.equal(
    resolve(dirname(PRODUCTION_CONFIG), config.tsconfig),
    resolve(ROOT, "api/tsconfig.worker.json"),
  );
  const temporaryConfig = resolve(ROOT, ".verification/static-workers/api-dryrun.json");
  assert.equal(
    resolve(dirname(temporaryConfig), resolvedConfig(infra, REQUESTS, temporaryConfig).tsconfig),
    resolve(ROOT, "api/tsconfig.worker.json"),
  );
  assert.equal(config.d1_databases[1].migrations_dir, resolve(ROOT, "api/forms/migrations"));
  assert.deepEqual(config.vars, before.vars);
  assert.throws(() => resolvedConfig(infra, "REPLACE_WITH_D1_DATABASE_ID"), /real form D1/);
  assert.throws(
    () => resolvedConfig(infra, infra.model.api.management_database.id),
    /real form D1/,
  );
});

test("a manually configured form database cannot silently resolve to a different resource", () => {
  const changed = { ...infra, api: structuredClone(infra.api) };
  changed.api.d1_databases[1].database_id = "cccccccc-cccc-cccc-cccc-cccccccccccc";
  assert.throws(() => resolvedConfig(changed, REQUESTS), /disagrees/);
  assert.throws(() => validateInventory(changed, state(true)), /ID drift/);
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
  const cf = { accountPath: (p) => p, get: async () => [] };
  await assert.rejects(checkSecrets(cf, infra), /BETTER_AUTH_SECRET.*ALLOWED_EMAILS/);
});

test("production schema preflight reads migration names only, not registration/member data", async () => {
  const queried = [];
  const cf = {
    accountPath: (p) => p,
    mutate: async (method, path, body) => {
      queried.push({ method, path, body });
      const directory = path.includes(REQUESTS) ? "api/forms/migrations" : "api/drizzle/migrations";
      return [
        {
          success: true,
          results: readdirSync(resolve(ROOT, directory))
            .filter((name) => name.endsWith(".sql"))
            .map((name) => ({ name })),
        },
      ];
    },
  };
  await checkMigrations(cf, infra, REQUESTS);
  assert.equal(queried.length, 2);
  assert.ok(
    queried.every((query) => query.body.sql === "SELECT name FROM d1_migrations ORDER BY name;"),
  );
});

test("retirement receipts require the current account, source, widget and all three Worker versions", () => {
  const current = state(true);
  const deployments = {
    "ama-api": "api-version",
    "ama-gest": "gest-version",
    "ama-projects": "project-version",
  };
  const receipt = {
    version: 2,
    account: ACCOUNT,
    zone: ZONE,
    source: "source-hash",
    sitekey: current.widgets[0].sitekey,
    deployments,
  };
  assert.doesNotThrow(() => validateReceipt(infra, current, receipt, "source-hash", deployments));
  for (const changed of [
    { ...receipt, account: "other" },
    { ...receipt, source: "stale" },
    { ...receipt, sitekey: "old-key" },
    { ...receipt, deployments: {} },
  ])
    assert.throws(
      () => validateReceipt(infra, current, changed, "source-hash", deployments),
      /stale/,
    );
});

test("active release metadata uses Worker deployments for all three applications", async () => {
  const paths = [];
  const cf = {
    accountPath: (p) => p,
    get: async (path) => {
      paths.push(path);
      return { deployments: [{ id: path.split("/").at(-2) }] };
    },
  };
  assert.deepEqual(await activeRelease(cf, infra), {
    "ama-api": "ama-api",
    "ama-gest": "ama-gest",
    "ama-projects": "ama-projects",
  });
  assert.ok(paths.every((path) => path.includes("/workers/scripts/") && !path.includes("/pages/")));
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
    this.current = structuredClone(current);
    this.mutations = [];
  }
  accountPath(path) {
    return `/accounts/${ACCOUNT}${path}`;
  }
  async list(path) {
    if (path.endsWith("/workers/domains")) return structuredClone(this.current.domains);
    if (path.endsWith("/workers/routes")) return structuredClone(this.current.routes);
    if (path === "/zones") return [this.current.zone];
    if (path.endsWith("/consumers")) return [];
    throw new Error(`Unexpected fake list: ${path}`);
  }
  async get() {
    return { bindings: [] };
  }
  async mutate(method, path) {
    this.mutations.push({ method, path });
    const id = path.split("/").at(-1);
    if (path.includes("/workers/routes/"))
      this.current.routes = this.current.routes.filter((route) => route.id !== id);
    else this.current.domains = this.current.domains.filter((domain) => domain.id !== id);
  }
}

test("one-time migration detaches only each client's own old routes/domains and is repeatable", async () => {
  const current = state(true, true);
  const cf = new RoutingCloudflare(current);
  await detachForMigration(cf, infra, ZONE, infra.model.clients[0]);
  assert.equal(cf.current.routes.length, 1, "Project API stays active while Gest is switched");
  assert.equal(
    cf.current.domains.find((domain) => domain.hostname === infra.model.clients[1].hostname)
      .service,
    "projects-site",
  );
  await detachForMigration(cf, infra, ZONE, infra.model.clients[1]);
  assert.equal(cf.current.routes.length, 0);
  assert.equal(cf.current.domains.length, 1, "The new API domain is untouched");
  assert.equal(cf.current.domains[0].service, "ama-api");
  assert.deepEqual(cf.current.databases, current.databases);
  const writes = cf.mutations.length;
  for (const app of infra.model.clients) await detachForMigration(cf, infra, ZONE, app);
  assert.equal(cf.mutations.length, writes);
  assert.ok(
    cf.mutations.every(
      (entry) => entry.method === "DELETE" && /\/workers\/(?:routes|domains)\//.test(entry.path),
    ),
  );
});

test("migration refuses changed domain or route ownership before any detach", async () => {
  const current = state(true, true);
  const app = infra.model.clients[1];
  for (const change of [
    (s) => {
      s.domains[2].service = "other";
    },
    (s) => {
      s.routes[0].script = "other";
    },
  ]) {
    const cf = new RoutingCloudflare(current);
    change(cf.current);
    await assert.rejects(
      detachForMigration(cf, infra, ZONE, app),
      /ownership changed|Unexpected route/,
    );
    assert.equal(cf.mutations.length, 0);
  }
});

test("retirement removes only old Worker scripts, never databases, queues or new Workers", async () => {
  const current = state(true);
  const cf = new RoutingCloudflare(current);
  const plan = await retirementPlan(cf, infra, current);
  assert.deepEqual(
    plan.map((step) => step.args),
    ["iam-app", "projects-site", "projects-api"].map((name) => ["delete", name]),
  );
  assert.equal(cf.mutations.length, 0, "Planning does not delete anything");
});

test("retirement blocks any remaining domain, zone route, queue or service reference", async () => {
  const current = state(true);
  const domain = new RoutingCloudflare(current);
  domain.current.domains.push({ hostname: "other.example", service: "iam-app" });
  await assert.rejects(retirementPlan(domain, infra, domain.current), /Custom Domain/);
  const route = new RoutingCloudflare(current);
  route.current.routes.push({ pattern: "other.example/*", script: "projects-api" });
  await assert.rejects(retirementPlan(route, infra, route.current), /zone route/);
  const queue = new RoutingCloudflare(current);
  const list = queue.list.bind(queue);
  queue.list = async (path) =>
    path.endsWith("/consumers") ? [{ script_name: "projects-api" }] : list(path);
  await assert.rejects(retirementPlan(queue, infra, queue.current), /queue consumer/);
  const binding = new RoutingCloudflare(current);
  binding.get = async () => ({ bindings: [{ type: "service", service: "iam-app" }] });
  await assert.rejects(retirementPlan(binding, infra, binding.current), /service binding/);
});

test("operation locks reject concurrent or interrupted remote operations", (t) => {
  const directory = fixture(t);
  const unlock = acquireLock("deploy", directory);
  assert.throws(() => acquireLock("deploy:migrate", directory), /lock exists/);
  unlock();
  assert.doesNotThrow(() => acquireLock("retire", directory)());
  writeFileSync(resolve(directory, "operation.json"), '{"pid":999999}');
  assert.throws(() => acquireLock("deploy", directory), /interrupted lock/);
});

for (const [file, args, message] of [
  ["scripts/cloudflare.mjs", ["provision"], /require --apply/],
  ["scripts/cloudflare.mjs", ["retire", "--apply"], /confirm=retire-legacy-workers/],
  ["scripts/cloudflare.mjs", ["rollback", "--apply"], /Use plan/],
  ["scripts/upload.mjs", ["api"], /root npm run deploy/],
  ["scripts/deploy.mjs", ["--migrate"], /confirm=maintenance-window/],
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
