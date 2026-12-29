import assert from "node:assert/strict";
import test from "node:test";
import {
  ACCOUNT_PERMISSIONS,
  ZONE_PERMISSIONS,
  connectCloudflare,
  storedToken,
} from "./cloudflare/token.mjs";

const ACCOUNT = "a".repeat(32);
const infra = { model: { zone: "example.org" } };
const NOW = Date.parse("2026-01-01T00:00:00Z");
const json = (result, status = 200) =>
  new Response(JSON.stringify({ success: status === 200, result, errors: [] }), { status });

function setup({ saved = null, expires = {} } = {}) {
  const calls = [];
  const store = { read: () => saved, write: (value) => (saved = value) };
  const cf = (_directory, args, env) => {
    assert.equal(env.CLOUDFLARE_API_TOKEN, "", "cf must use its own login");
    calls.push(args);
    const command = args.slice(0, 3).join(" ");
    if (command.startsWith("zones list"))
      return JSON.stringify([
        { id: "zone1", name: "example.org", status: "active", account: { id: ACCOUNT } },
      ]);
    if (command === "accounts tokens permission-groups")
      return JSON.stringify([
        ...ACCOUNT_PERMISSIONS.map((name) => ({ id: name, name, scopes: ["com.cloudflare.api.account"] })),
        ...ZONE_PERMISSIONS.map((name) => ({ id: name, name, scopes: ["com.cloudflare.api.account.zone"] })),
      ]);
    if (command === "accounts tokens create") return JSON.stringify({ id: "new", value: "new-token" });
    return "";
  };
  const fetch = async (_url, options) => {
    const token = options.headers.Authorization.slice("Bearer ".length);
    if (expires[token] === "rejected") return json(null, 401);
    return json({ status: "active", expires_on: expires[token] ?? "2026-04-01T00:00:00Z" });
  };
  return { calls, options: { env: {}, cf, store, fetch, now: () => NOW } };
}

test("a valid stored token is reused without calling cf", async () => {
  const first = setup();
  const issued = await storedToken(infra, first.options);
  const second = setup({ saved: issued });
  assert.equal((await storedToken(infra, second.options)).token, "new-token");
  assert.deepEqual(second.calls, []);
});

test("a new token is limited to the account and zone, and replaces the old one", async () => {
  const { grants } = await storedToken(infra, setup().options);
  for (const expiry of ["rejected", "2026-01-03T00:00:00Z"]) {
    const { calls, options } = setup({
      saved: { account: ACCOUNT, id: "old", token: "old-token", grants },
      expires: { "old-token": expiry },
    });
    assert.equal((await storedToken(infra, options)).token, "new-token");
    const create = calls.find((args) => args[2] === "create");
    const body = JSON.parse(create[create.indexOf("--body") + 1]);
    assert.deepEqual(
      body.policies.map((policy) => Object.keys(policy.resources)[0]),
      [`com.cloudflare.api.account.${ACCOUNT}`, "com.cloudflare.api.account.zone.zone1"],
    );
    assert.equal(body.expires_on, "2026-04-01T00:00:00Z");
    assert.ok(calls.some((args) => args[2] === "delete" && args[3] === "old"));
  }
});

test("an outage does not issue a token", async () => {
  const { grants } = await storedToken(infra, setup().options);
  const { calls, options } = setup({ saved: { account: ACCOUNT, token: "old-token", grants } });
  await assert.rejects(
    storedToken(infra, { ...options, fetch: async () => json(null, 500) }),
    /HTTP 500/,
  );
  assert.deepEqual(calls, []);
});

test("CI and other platforms require the variable and never touch cf or the Keychain", async () => {
  const forbidden = () => assert.fail("must not run");
  const options = { cf: forbidden, store: { read: forbidden, write: forbidden } };
  for (const extra of [{ platform: "linux", env: {} }, { platform: "darwin", env: { CI: "1" } }])
    await assert.rejects(connectCloudflare(infra, { ...options, ...extra }), /CLOUDFLARE_API_TOKEN/);
});
