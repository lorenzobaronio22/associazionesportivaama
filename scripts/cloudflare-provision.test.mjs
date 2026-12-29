import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { Cloudflare } from "./cloudflare/client.mjs";
import { loadInfrastructure, ROOT } from "./cloudflare/config.mjs";
import { inventory, validateInventory } from "./cloudflare/inventory.mjs";
import { exportDatabase } from "./cloudflare/export.mjs";
import {
  installSecrets,
  migrateDatabases,
  missingSecretInputs,
  provision,
} from "./cloudflare/provision.mjs";
import { dashboardVars } from "./cloudflare.mjs";

const infra = loadInfrastructure();
const ACCOUNT = "a".repeat(32);
const OTHER = "b".repeat(32);
const ZONE = "c".repeat(32);
const AMA = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
const token = "fake-token-not-for-output";
const json = (result) => Response.json({ success: true, result });
const zone = (account, status = "active") => ({
  name: infra.model.zone,
  status,
  account: { id: account },
});

test("the API token discovers the account by the active zone", async () => {
  const cf = await Cloudflare.connect(infra, {
    env: { CLOUDFLARE_API_TOKEN: token },
    fetch: async (url, options) => {
      assert.equal(options.headers.Authorization, `Bearer ${token}`);
      assert.equal(new URL(url).searchParams.get("name"), infra.model.zone);
      return json([zone(ACCOUNT), zone(OTHER, "moved")]);
    },
  });
  assert.equal(cf.account, ACCOUNT);
  assert.equal(cf.deploymentEnv({}).CLOUDFLARE_ACCOUNT_ID, ACCOUNT);
  assert.equal(cf.deploymentEnv({}).CLOUDFLARE_API_TOKEN, token);
});

test("an explicit account is used without any lookup", async () => {
  const cf = await Cloudflare.connect(infra, {
    env: { CLOUDFLARE_ACCOUNT_ID: ACCOUNT, CLOUDFLARE_API_TOKEN: token },
    fetch: () => {
      throw Error("must not run");
    },
  });
  assert.equal(cf.account, ACCOUNT);
});

test("account discovery refuses a missing token and missing or ambiguous active zones", async () => {
  await assert.rejects(Cloudflare.connect(infra, { env: {} }), /CLOUDFLARE_API_TOKEN/);
  for (const zones of [[], [zone(ACCOUNT, "pending")], [zone(ACCOUNT), zone(OTHER)]])
    await assert.rejects(
      Cloudflare.connect(infra, {
        env: { CLOUDFLARE_API_TOKEN: token },
        fetch: async () => json(zones),
      }),
      /uniquely/,
    );
});

test("D1 export polls to completion and never sends the token to the download URL", async () => {
  const bodies = [];
  const cf = {
    accountPath: (p) => p,
    mutate: async (_method, path, body) => {
      assert.equal(path, `/d1/database/${AMA}/export`);
      bodies.push(body);
      return bodies.length === 1
        ? { success: true, status: "active", at_bookmark: "one" }
        : { success: true, status: "complete", result: { signed_url: "https://r2.test/dump" } };
    },
  };
  const sql = await exportDatabase(cf, AMA, {
    fetch: async (url, options) => {
      assert.equal(url, "https://r2.test/dump");
      assert.equal(options.headers, undefined);
      return new Response("CREATE TABLE a(id);");
    },
  });
  assert.equal(sql, "CREATE TABLE a(id);");
  assert.deepEqual(bodies, [
    { output_format: "polling" },
    { output_format: "polling", current_bookmark: "one" },
  ]);
  await assert.rejects(
    exportDatabase({ ...cf, mutate: async () => ({ status: "error", error: "private" }) }, AMA),
    (error) => /export failed/.test(error.message) && !error.message.includes("private"),
  );
});

test("dashboard vars are re-declared on upload, but secrets and local bindings are not", async () => {
  const cf = {
    accountPath: (p) => p,
    get: async () => ({
      bindings: [
        { name: "NOTE", type: "plain_text", text: "kept" },
        { name: "FLAGS", type: "json", json: { a: 1 } },
        { name: "RESEND_API_KEY", type: "secret_text" },
        { name: "LOCAL_API_ORIGIN", type: "plain_text", text: "no" },
        { name: "DB", type: "d1", id: AMA },
      ],
    }),
  };
  assert.deepEqual(await dashboardVars(cf, infra), { NOTE: "kept", FLAGS: { a: 1 } });
});

class Fake {
  constructor() {
    this.account = ACCOUNT;
    this.calls = [];
    this.commands = [];
    this.conflicts = [];
    this.databases = [];
    this.queues = [];
    this.widgets = [];
    this.names = [];
    this.bindings = [];
    this.domains = [];
    this.workers = [];
  }
  accountPath(p) {
    return `/accounts/${this.account}${p}`;
  }
  deploymentEnv() {
    return { CLOUDFLARE_ACCOUNT_ID: ACCOUNT, CLOUDFLARE_API_TOKEN: token };
  }
  async list(path) {
    this.calls.push({ method: "GET", path });
    if (path === "/zones") return [{ id: ZONE, name: infra.model.zone, status: "active" }];
    if (path.endsWith("/d1/database")) return structuredClone(this.databases);
    if (path.endsWith("/queues")) return structuredClone(this.queues);
    if (path.endsWith("/workers/domains")) return structuredClone(this.domains);
    if (path.endsWith("/workers/routes") || path.endsWith("/consumers")) return [];
    if (path.endsWith("/workers/scripts")) return structuredClone(this.workers);
    if (path.endsWith("/challenges/widgets"))
      return this.widgets.map((w) => ({ ...w, secret: "must-not-enter-inventory" }));
    throw new Error(`Unexpected list ${path}`);
  }
  async get(path) {
    this.calls.push({ method: "GET", path });
    if (path.endsWith("/secrets")) return this.names.map((name) => ({ name, type: "secret_text" }));
    if (path.endsWith("/settings")) return { bindings: this.bindings };
    if (path.endsWith("/time_travel/bookmark")) return { bookmark: "bookmark-1" };
    if (path.includes("/challenges/widgets/"))
      return { ...this.widgets[0], secret: "private-widget-secret-not-for-output" };
    throw new Error(`Unexpected get ${path}`);
  }
  async mutate(method, path, body) {
    this.calls.push({ method, path, body });
    if (path.includes("/domains/changeset"))
      return { conflicting: this.conflicts, added: [], updated: [], removed: [] };
    if (path.endsWith("/challenges/widgets")) {
      this.widgets.push({ ...body, sitekey: "0x4-public-widget" });
      return { ...this.widgets[0], secret: "private-widget-secret-not-for-output" };
    }
    if (path.endsWith("/secrets")) {
      assert.equal(body.type, "secret_text");
      this.names.push(body.name);
      return { name: body.name, type: body.type };
    }
    if (path.endsWith("/query")) return await this.query(body);
    if (path.endsWith("/d1/database")) {
      this.databases.push({ name: body.name, uuid: AMA });
      return this.databases.at(-1);
    }
    if (path.endsWith("/queues")) {
      this.queues.push({ queue_name: body.queue_name, queue_id: `queue-${this.queues.length}` });
      return this.queues.at(-1);
    }
    throw new Error(`Unexpected mutate ${method} ${path}`);
  }
  query(body) {
    if (body.sql === "SELECT name FROM d1_migrations ORDER BY name;")
      return [
        {
          success: true,
          results: readdirSync(`${ROOT}/api/drizzle/migrations`)
            .filter((name) => name.endsWith(".sql"))
            .map((name) => ({ name })),
        },
      ];
    throw new Error(`Unexpected query ${body.sql}`);
  }
  run = (directory, args, env) => {
    assert.equal(env.CLOUDFLARE_ACCOUNT_ID, ACCOUNT);
    this.commands.push([directory, ...args]);
  };
}

const writes = (cf) =>
  cf.calls.filter((c) => c.method !== "GET" && !c.path.includes("changeset"));

test("IaC creates only the missing ama D1, new queues and Turnstile", async () => {
  const cf = new Fake();
  const result = await provision(cf, infra);
  assert.equal(result.database.uuid, AMA);
  assert.deepEqual(
    writes(cf).map((c) => [c.path.replace(`/accounts/${ACCOUNT}`, ""), c.body.name ?? c.body.queue_name]),
    [
      ["/d1/database", "ama"],
      ["/queues", "ama-form-email-dead"],
      ["/queues", "ama-form-email"],
      ["/challenges/widgets", infra.model.turnstile.name],
    ],
  );
  assert.ok(!JSON.stringify(result).includes("secret"));
  await provision(cf, infra);
  assert.equal(writes(cf).length, 4);
  assert.equal(cf.widgets.length, 1);
});

test("provisioning reuses existing ama D1, queues and widget", async () => {
  const cf = new Fake();
  cf.databases.push({ name: "ama", uuid: AMA });
  cf.queues.push({ queue_name: "ama-form-email", queue_id: "new-q" });
  cf.queues.push({ queue_name: "ama-form-email-dead", queue_id: "new-qd" });
  cf.widgets.push({ ...infra.model.turnstile, sitekey: "0x4-public-widget" });
  const result = await provision(cf, infra);
  assert.equal(result.database.uuid, AMA);
  assert.deepEqual(writes(cf), []);
});

test("installSecrets installs only missing secrets from env and the widget, never logs values", async () => {
  const cf = new Fake();
  cf.workers.push({ id: "ama-api" });
  cf.widgets.push({ ...infra.model.turnstile, sitekey: "0x4-public-widget" });
  const env = {
    BETTER_AUTH_SECRET: "private-auth-secret",
    RESEND_API_KEY: "private-resend-secret",
    ALLOWED_EMAILS: "private-allowlist@example.test",
  };
  const original = { ...env };
  await installSecrets(cf, infra, cf.widgets[0], env);
  const writes = cf.calls.filter((c) => c.method === "PUT" && c.path.endsWith("/secrets"));
  assert.deepEqual(writes.map((c) => c.body.name).sort(), [
    "ALLOWED_EMAILS",
    "BETTER_AUTH_SECRET",
    "RESEND_API_KEY",
    "TURNSTILE_SECRET_KEY",
  ]);
  assert.equal(
    writes.find((c) => c.body.name === "TURNSTILE_SECRET_KEY").body.text,
    "private-widget-secret-not-for-output",
  );
  assert.deepEqual(env, original);
  const count = writes.length;
  await installSecrets(cf, infra, cf.widgets[0], env);
  assert.equal(
    cf.calls.filter((c) => c.method === "PUT" && c.path.endsWith("/secrets")).length,
    count,
  );
});

test("missing or mismatched secret inputs stop before any secret mutation", async () => {
  const cf = new Fake();
  cf.workers.push({ id: "ama-api" });
  cf.widgets.push({ ...infra.model.turnstile, sitekey: "0x4-public-widget" });
  const inputs = await missingSecretInputs(cf, infra, {});
  assert.deepEqual(inputs, ["BETTER_AUTH_SECRET", "RESEND_API_KEY", "ALLOWED_EMAILS"]);
  assert.deepEqual(
    await missingSecretInputs(cf, infra, {
      BETTER_AUTH_SECRET: "a",
      RESEND_API_KEY: "b",
      ALLOWED_EMAILS: "c",
    }),
    [],
  );
  await assert.rejects(
    installSecrets(cf, infra, cf.widgets[0], { RESEND_API_KEY: "only-one" }),
    /Missing secret input BETTER_AUTH_SECRET/,
  );
  assert.equal(cf.calls.filter((c) => c.method === "PUT" && c.path.endsWith("/secrets")).length, 0);
});

test("a conflicting managed widget never gets a guessed or rotated secret", async () => {
  const cf = new Fake();
  cf.workers.push({ id: "ama-api" });
  cf.widgets.push({ ...infra.model.turnstile, sitekey: "public", domains: ["unreviewed.example"] });
  await assert.rejects(installSecrets(cf, infra, cf.widgets[0], {}), /managed widget/);
  assert.equal(cf.calls.filter((c) => c.method === "PUT" && c.path.endsWith("/secrets")).length, 0);
});

test("database migration bookmarks the single ama D1 and never clears auth tables", async () => {
  const cf = new Fake();
  cf.databases.push({ name: "ama", uuid: AMA });
  await migrateDatabases(cf, infra, { name: "ama", uuid: AMA }, cf.run);
  assert.ok(cf.calls[0].path.endsWith(`/d1/database/${AMA}/time_travel/bookmark`));
  assert.deepEqual(cf.commands, [
    ["api", "d1", "migrations", "apply", AMA, "--dir", "drizzle/migrations"],
  ]);
});

test("inventory strips widget secrets and computes DNS conflicts with Workers APIs, not DNS access", async () => {
  const cf = new Fake();
  cf.widgets.push({ ...infra.model.turnstile, sitekey: "public" });
  const current = await inventory(cf, infra);
  assert.ok(!JSON.stringify(current).includes("must-not-enter-inventory"));
  assert.ok(cf.calls.every((c) => !c.path.includes("dns_records")));
  cf.conflicts = [{ hostname: infra.model.api.hostname }];
  assert.throws(
    () => validateInventory(infra, { ...current, conflicts: cf.conflicts }),
    /Conflicting existing DNS/,
  );
});

test("production release verifies first, builds, uploads the API before clients and checks secrets", () => {
  const source = readFileSync(`${ROOT}/scripts/deploy.mjs`, "utf8");
  assert.ok(source.indexOf('runVP(["run", "verify"])') < source.indexOf("await prepare(cf"));
  assert.ok(
    source.indexOf('runVP(["run", "verify"])') <
      source.indexOf('runVP(["run", "build"], buildEnv)'),
  );
  const apiAt = source.indexOf('runCF("api"');
  assert.ok(apiAt > source.indexOf('runVP(["run", "build"], buildEnv)'));
  assert.ok(apiAt > source.indexOf("validateAPIBuild(infra, database.uuid)"));
  assert.ok(source.indexOf("await installSecrets") > apiAt);
  const clientsAt = source.indexOf("for (const client of infra.model.clients)\n    runCF");
  assert.ok(clientsAt > source.indexOf("await installSecrets"));
  assert.ok(source.includes('["deploy", "--prebuilt", "--no-provision"]'));
  assert.ok(source.includes("AMA_DASHBOARD_VARS"));
  assert.ok(source.includes("validateInventory(infra, await inventory(cf, infra))"));
  assert.equal(infra.model.api.name, "ama-api");
  assert.equal(infra.model.api.database.name, "ama");
});
