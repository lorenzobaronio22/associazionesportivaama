import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { Cloudflare } from "./cloudflare/client.mjs";
import { loadInfrastructure, ROOT } from "./cloudflare/config.mjs";
import { inventory, validateInventory } from "./cloudflare/inventory.mjs";
import { wranglerJSON } from "./cloudflare/auth.mjs";
import {
  installSecrets,
  migrateDatabases,
  missingSecretInputs,
  provision,
} from "./cloudflare/provision.mjs";

const infra = loadInfrastructure();
const ACCOUNT = "a".repeat(32);
const OTHER = "b".repeat(32);
const ZONE = "c".repeat(32);
const AMA = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
const LEGACY_IAM = "cccccccc-cccc-cccc-cccc-cccccccccccc";
const token = "fake-oauth-not-for-output";
const json = (result) => Response.json({ success: true, result });

test("Wrangler login supplies OAuth in memory and discovers the account by the active zone", async () => {
  const commands = [];
  const cli = async (args) => {
    commands.push(args);
    return args[0] === "auth"
      ? { type: "oauth", token }
      : {
          loggedIn: true,
          email: "not-for-output@example.test",
          accounts: [{ id: OTHER }, { id: ACCOUNT }],
        };
  };
  const cf = await Cloudflare.connect(infra, {
    env: {},
    cli,
    fetch: async (url, options) => {
      assert.equal(options.headers.Authorization, `Bearer ${token}`);
      return json(
        url.includes(ACCOUNT)
          ? [{ name: infra.model.zone, status: "active" }]
          : [{ name: infra.model.zone, status: "disabled" }],
      );
    },
  });
  assert.equal(cf.account, ACCOUNT);
  assert.deepEqual(commands, [["auth", "token"], ["whoami"]]);
  assert.equal(cf.deploymentEnv({}).CLOUDFLARE_ACCOUNT_ID, ACCOUNT);
  assert.equal(cf.deploymentEnv({}).CLOUDFLARE_API_TOKEN, token);
});

test("Wrangler secret stdout is captured without disk logging and all failure output is redacted", () => {
  const output = wranglerJSON(
    ["auth", "token"],
    { WRANGLER_WRITE_LOGS: "true", WRANGLER_LOG_SANITIZE: "false" },
    (_exe, args, options) => {
      assert.deepEqual(args.slice(-3), ["auth", "token", "--json"]);
      assert.deepEqual(options.stdio, ["ignore", "pipe", "pipe"]);
      assert.equal(options.env.WRANGLER_WRITE_LOGS, "false");
      assert.equal(options.env.WRANGLER_LOG_SANITIZE, "true");
      return { status: 0, stdout: JSON.stringify({ type: "oauth", token }) };
    },
  );
  assert.equal(output.token, token);
  for (const result of [
    { status: 1, stdout: token, stderr: token },
    { status: 0, stdout: token },
  ])
    assert.throws(
      () => wranglerJSON(["auth", "token"], {}, () => result),
      (error) => !error.message.includes(token),
    );
});

test("CI credentials remain optional and pin all child CLIs without invoking login", async () => {
  const cf = await Cloudflare.connect(infra, {
    env: { CLOUDFLARE_ACCOUNT_ID: ACCOUNT, CLOUDFLARE_API_TOKEN: token },
    cli: () => {
      throw Error("must not run");
    },
  });
  assert.equal(cf.account, ACCOUNT);
});

test("account discovery refuses missing/ambiguous active zones and unsupported global keys", async () => {
  for (const accounts of [[], [{ id: ACCOUNT }], [{ id: ACCOUNT }, { id: OTHER }]]) {
    await assert.rejects(
      Cloudflare.connect(infra, {
        env: {},
        cli: async (args) =>
          args[0] === "auth" ? { type: "oauth", token } : { loggedIn: true, accounts },
        fetch: async () =>
          json(
            accounts.length === 2
              ? [{ name: infra.model.zone, status: "active" }]
              : [],
          ),
      }),
      /account|uniquely/,
    );
  }
  await assert.rejects(
    Cloudflare.connect(infra, { env: {}, cli: async () => ({ type: "api_key", key: token }) }),
    /Global API keys/,
  );
});

class Fake {
  constructor() {
    this.account = ACCOUNT;
    this.calls = [];
    this.commands = [];
    this.conflicts = [];
    this.databases = [{ name: "iam-app", uuid: LEGACY_IAM }];
    this.queues = [
      { queue_name: "projects-form-email", queue_id: "old-queue" },
      { queue_name: "projects-form-email-dead", queue_id: "old-queue-dead" },
    ];
    this.widgets = [];
    this.names = [];
    this.bindings = [];
    this.domains = [
      { id: "old-api", hostname: infra.model.api.hostname, service: "iam-app" },
      { id: "old-gest", hostname: infra.model.clients[0].hostname, service: "iam-app" },
      { id: "old-project", hostname: infra.model.clients[1].hostname, service: "projects-site" },
    ];
    this.workers = ["iam-app", "projects-site", "projects-api"].map((id) => ({ id }));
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
    if (path.endsWith("/secrets"))
      return this.names.map((name) => ({ name, type: "secret_text" }));
    if (path.endsWith("/settings")) return { bindings: this.bindings };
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
    if (path.endsWith("/query")) {
      const result = await this.query(body);
      return result;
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
  run = (step, env) => {
    assert.equal(env.CLOUDFLARE_ACCOUNT_ID, ACCOUNT);
    this.commands.push(step.args);
    if (step.args[0] === "d1" && step.args[1] === "create")
      this.databases.push({ name: step.args[2], uuid: AMA });
    if (step.args[0] === "queues")
      this.queues.push({ queue_name: step.args[2], queue_id: `queue-${this.queues.length}` });
  };
}

test("IaC creates only the missing ama D1, new queues and Turnstile, then writes the real production config", async () => {
  const cf = new Fake();
  const written = [];
  const result = await provision(cf, infra, cf.run, (_infra, id) => written.push(id));
  assert.equal(result.database.uuid, AMA);
  assert.deepEqual(cf.commands, [
    ["d1", "create", "ama"],
    ["queues", "create", "ama-form-email-dead"],
    ["queues", "create", "ama-form-email"],
  ]);
  assert.deepEqual(written, [AMA]);
  const writes = cf.calls.filter((c) => c.method !== "GET" && !c.path.includes("changeset"));
  assert.equal(writes.length, 1);
  assert.equal(writes[0].path, `/accounts/${ACCOUNT}/challenges/widgets`);
  assert.ok(!JSON.stringify(result).includes("secret"));
  assert.deepEqual(
    cf.databases.find((db) => db.name === "iam-app"),
    { name: "iam-app", uuid: LEGACY_IAM },
  );
  const commands = cf.commands.length;
  await provision(cf, infra, cf.run, (_infra, id) => written.push(id));
  assert.equal(cf.commands.length, commands);
  assert.equal(cf.widgets.length, 1);
});

test("provisioning reuses existing ama D1/queues/widget and never recreates legacy resources", async () => {
  const cf = new Fake();
  cf.databases.push({ name: "ama", uuid: AMA });
  cf.queues.push({ queue_name: "ama-form-email", queue_id: "new-q" });
  cf.queues.push({ queue_name: "ama-form-email-dead", queue_id: "new-qd" });
  cf.widgets.push({ ...infra.model.turnstile, sitekey: "0x4-public-widget" });
  const written = [];
  const result = await provision(cf, infra, cf.run, (_infra, id) => written.push(id));
  assert.equal(result.database.uuid, AMA);
  assert.deepEqual(cf.commands, []);
  assert.deepEqual(written, [AMA]);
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
  assert.deepEqual(
    writes.map((c) => c.body.name).sort(),
    ["ALLOWED_EMAILS", "BETTER_AUTH_SECRET", "RESEND_API_KEY", "TURNSTILE_SECRET_KEY"],
  );
  assert.equal(
    writes.find((c) => c.body.name === "TURNSTILE_SECRET_KEY").body.text,
    "private-widget-secret-not-for-output",
  );
  assert.deepEqual(env, original);
  const count = writes.length;
  await installSecrets(cf, infra, cf.widgets[0], env);
  assert.equal(cf.calls.filter((c) => c.method === "PUT" && c.path.endsWith("/secrets")).length, count);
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
  const written = [];
  await migrateDatabases(
    cf,
    infra,
    { name: "ama", uuid: AMA },
    cf.run,
    (_infra, id) => written.push(id),
  );
  assert.deepEqual(cf.commands.length, 2);
  assert.deepEqual(cf.commands[0].slice(0, 3), ["d1", "time-travel", "info"]);
  assert.equal(cf.commands[0][3], "ama");
  assert.deepEqual(cf.commands[1].slice(0, 3), ["d1", "migrations", "apply"]);
  assert.equal(cf.commands[1][3], "ama");
  assert.ok(cf.commands[1].includes("--remote"));
  assert.ok(!JSON.stringify(cf.commands).includes("delete"));
  assert.deepEqual(written, [AMA]);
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

test("production release verifies first, uploads the API before clients and preserves secrets on deploy", () => {
  const source = readFileSync(`${ROOT}/scripts/deploy.mjs`, "utf8");
  assert.ok(source.indexOf('runVP(["run", "verify"])') < source.indexOf("await prepare(cf"));
  assert.ok(source.indexOf('"deploy:upload"') < source.indexOf("await installSecrets"));
  const clientsAt = source.indexOf("for (const client of infra.model.clients)");
  assert.ok(source.indexOf("await installSecrets") < clientsAt);
  assert.match(
    source.slice(clientsAt),
    /runVP\(\["run", "--filter", client\.directory, "deploy:upload"\], env\)/,
  );
  const upload = readFileSync(`${ROOT}/scripts/upload.mjs`, "utf8");
  assert.ok(upload.includes('"deploy", "--keep-vars", "--config"'));
  assert.ok(upload.includes("await inventory(cf, infra)"));
  assert.equal(infra.model.api.name, "ama-api");
  assert.equal(infra.model.api.package, "ama-api");
  assert.equal(infra.model.api.database.name, "ama");
});
