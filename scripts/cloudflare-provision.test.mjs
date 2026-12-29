import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Cloudflare } from "./cloudflare/client.mjs";
import { loadInfrastructure, ROOT } from "./cloudflare/config.mjs";
import { inventory, validateInventory } from "./cloudflare/inventory.mjs";
import { wranglerJSON } from "./cloudflare/auth.mjs";
import { provision, migrateDatabases } from "./cloudflare/provision.mjs";
const infra = loadInfrastructure();
const ACCOUNT = "a".repeat(32),
  OTHER = "b".repeat(32),
  ZONE = "c".repeat(32);
const REQUESTS = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
const token = "fake-oauth-not-for-output";
const json = (result) => Response.json({ success: true, result });

test("Wrangler login supplies OAuth in memory and discovers the account by the preserved D1 identity", async () => {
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
          ? [{ name: "iam-app", uuid: infra.model.api.management_database.id }]
          : [],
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
test("account discovery refuses missing/ambiguous management D1 and unsupported global keys", async () => {
  for (const accounts of [[], [{ id: ACCOUNT }], [{ id: ACCOUNT }, { id: OTHER }]]) {
    await assert.rejects(
      Cloudflare.connect(infra, {
        env: {},
        cli: async (args) =>
          args[0] === "auth" ? { type: "oauth", token } : { loggedIn: true, accounts },
        fetch: async () =>
          json(
            accounts.length === 2
              ? [{ name: "iam-app", uuid: infra.model.api.management_database.id }]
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
    this.databases = [{ name: "iam-app", uuid: infra.model.api.management_database.id }];
    this.queues = [];
    this.widgets = [];
    this.names = ["BETTER_AUTH_SECRET", "RESEND_API_KEY"];
    this.bindings = [
      { name: "DB", type: "d1", id: infra.model.api.management_database.id },
      { name: "ALLOWED_EMAILS", type: "plain_text", text: "private-test-value@example.test" },
    ];
    this.domains = [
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
    throw Error(`Unexpected list ${path}`);
  }
  async get(path) {
    this.calls.push({ method: "GET", path });
    if (path.endsWith("/secrets")) return this.names.map((name) => ({ name, type: "secret_text" }));
    if (path.endsWith("/settings")) return { bindings: this.bindings };
    if (path.includes("/challenges/widgets/"))
      return { ...this.widgets[0], secret: "private-widget-secret-not-for-output" };
    throw Error(`Unexpected get ${path}`);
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
      assert.equal(body.name, "TURNSTILE_SECRET_KEY");
      this.names.push(body.name);
      return { name: body.name, type: body.type };
    }
    if (path.endsWith("/query")) {
      assert.equal(body.sql, "SELECT name FROM d1_migrations ORDER BY name;");
      const directory = path.includes(REQUESTS) ? "api/forms/migrations" : "api/drizzle/migrations";
      const { readdirSync } = await import("node:fs");
      return [
        {
          success: true,
          results: readdirSync(`${ROOT}/${directory}`)
            .filter((n) => n.endsWith(".sql"))
            .map((name) => ({ name })),
        },
      ];
    }
    throw Error(`Unexpected mutate ${method} ${path}`);
  }
  run = (step, env) => {
    assert.equal(env.CLOUDFLARE_ACCOUNT_ID, ACCOUNT);
    this.commands.push(step.args);
    if (step.args[0] === "d1" && step.args[1] === "create")
      this.databases.push({ name: step.args[2], uuid: REQUESTS });
    if (step.args[0] === "queues")
      this.queues.push({ queue_name: step.args[2], queue_id: `queue-${this.queues.length}` });
  };
}
test("IaC creates missing form D1/queues/widget, installs only its matching secret, and never recreates IAM", async () => {
  const cf = new Fake();
  const result = await provision(cf, infra, cf.run, () => {});
  assert.equal(result.database.uuid, REQUESTS);
  assert.deepEqual(cf.commands, [
    ["d1", "create", "projects-form-requests"],
    ["queues", "create", "projects-form-email-dead"],
    ["queues", "create", "projects-form-email"],
  ]);
  const writes = cf.calls.filter((c) => c.method !== "GET" && !c.path.includes("changeset"));
  assert.equal(writes.length, 2);
  assert.equal(writes[0].body.region, "world");
  assert.equal(writes[1].path, `/accounts/${ACCOUNT}/workers/scripts/iam-app/secrets`);
  assert.equal(writes[1].body.text, "private-widget-secret-not-for-output");
  assert.ok(!JSON.stringify(result).includes("secret"));
  assert.deepEqual(cf.databases[0], {
    name: "iam-app",
    uuid: infra.model.api.management_database.id,
  });
  const commands = cf.commands.length;
  await provision(cf, infra, cf.run, () => {});
  assert.equal(cf.commands.length, commands);
  assert.equal(cf.widgets.length, 1);
});
test("provisioning stops before creation when existing auth/Resend/signup material is missing", async () => {
  for (const mutate of [
    (cf) => {
      cf.names = [];
    },
    (cf) => {
      cf.bindings = [];
    },
    (cf) => {
      cf.workers = [];
    },
    (cf) => {
      cf.bindings = cf.bindings.filter((binding) => binding.name !== "ALLOWED_EMAILS");
    },
    (cf) => {
      cf.bindings.find((binding) => binding.name === "DB").id = REQUESTS;
    },
  ]) {
    const cf = new Fake();
    mutate(cf);
    await assert.rejects(
      provision(cf, infra, cf.run, () => {}),
      /Missing preserved|signup binding|existing iam-app|management D1 binding/,
    );
    assert.equal(cf.commands.length, 0);
    assert.equal(
      cf.calls.filter((c) => c.method !== "GET" && !c.path.includes("changeset")).length,
      0,
    );
  }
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
test("a conflicting managed widget never gets a guessed or rotated secret", async () => {
  const cf = new Fake();
  cf.widgets.push({ ...infra.model.turnstile, sitekey: "public", domains: ["unreviewed.example"] });
  await assert.rejects(
    provision(cf, infra, cf.run, () => {}),
    /Turnstile/,
  );
  assert.equal(cf.commands.length, 0);
});
test("database migration bookmarks both preserved D1 resources and never clears auth tables", async () => {
  const cf = new Fake();
  await migrateDatabases(
    cf,
    infra,
    { name: "projects-form-requests", uuid: REQUESTS },
    cf.run,
    () => {},
  );
  assert.equal(cf.commands.length, 4);
  for (let i = 0; i < 4; i += 2) {
    assert.deepEqual(cf.commands[i].slice(0, 3), ["d1", "time-travel", "info"]);
    assert.deepEqual(cf.commands[i + 1].slice(0, 3), ["d1", "migrations", "apply"]);
  }
  assert.ok(!JSON.stringify(cf.commands).includes("delete"));
});
test("in-place release verifies before provisioning and frees old Gest before uploading IAM with preserved vars", () => {
  const source = readFileSync(`${ROOT}/scripts/deploy.mjs`, "utf8");
  assert.ok(source.indexOf('runVP(["run", "verify"])') < source.indexOf("await provision(cf"));
  assert.ok(
    source.indexOf("if (migrate) await journal(infra.model.clients[0]") <
      source.indexOf('infra.model.api.package, "deploy:upload"'),
  );
  const upload = readFileSync(`${ROOT}/scripts/upload.mjs`, "utf8");
  assert.ok(upload.includes('"deploy", "--keep-vars", "--config"'));
  assert.ok(upload.includes("await inventory(cf, infra)"));
  assert.equal(infra.model.api.name, "iam-app");
  assert.equal(infra.model.api.package, "ama-api");
});
