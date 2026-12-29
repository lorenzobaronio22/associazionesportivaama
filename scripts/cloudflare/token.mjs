// Without CLOUDFLARE_API_TOKEN, issue a least-privilege account token through the
// `cf auth login` session and keep it in the macOS Keychain. Never printed.
import { spawnSync } from "node:child_process";
import { hostname } from "node:os";
import { setTimeout as sleep } from "node:timers/promises";
import { Cloudflare } from "./client.mjs";
import { runCF } from "./cli.mjs";

const SERVICE = "ama-cloudflare-api-token";
const DAY = 86_400_000;
const LIFETIME_DAYS = 90;
const RENEW_BEFORE_DAYS = 7;
// Keep in step with the table in infra/README.md; a change issues a new token.
export const ACCOUNT_PERMISSIONS = [
  "Workers Scripts Write",
  "D1 Write",
  "Queues Write",
  "Turnstile Sites Write",
];
export const ZONE_PERMISSIONS = ["Zone Read", "Workers Routes Write"];
const GRANTS = [...ACCOUNT_PERMISSIONS, ...ZONE_PERMISSIONS].join(",");

export function keychain(service = SERVICE, spawn = spawnSync) {
  const read = () => {
    const result = spawn("security", ["find-generic-password", "-s", service, "-a", "ama", "-w"], {
      encoding: "utf8",
    });
    if (result.status === 44) return null;
    if (result.status !== 0) throw new Error("Cannot read the macOS Keychain; unlock it and retry.");
    try {
      return JSON.parse(Buffer.from(result.stdout.trim(), "base64").toString("utf8"));
    } catch {
      return null;
    }
  };
  return {
    read,
    write(value) {
      const encoded = Buffer.from(JSON.stringify(value)).toString("base64");
      // Through stdin, so the token never appears in a process argument list.
      spawn("security", ["-i"], {
        input: `add-generic-password -U -s ${service} -a ama -w ${encoded}\n`,
        encoding: "utf8",
      });
      if (read()?.token !== value.token)
        throw new Error("Could not save the API token in the macOS Keychain.");
    },
  };
}

function cfJSON(cf, env, args) {
  let output;
  try {
    // A blank token makes cf use its own login.
    output = cf(".", args, { ...env, CLOUDFLARE_API_TOKEN: "" }, { capture: true });
  } catch (error) {
    throw new Error(
      `${error.message}. Run npx cf auth login, or set CLOUDFLARE_API_TOKEN (see infra/README.md).`,
    );
  }
  return JSON.parse(output);
}

export async function issueToken(infra, { env, cf = runCF, now = Date.now, days = LIFETIME_DAYS }) {
  const zones = cfJSON(cf, env, ["zones", "list", "--name", infra.model.zone]).filter(
    (zone) =>
      zone.name === infra.model.zone &&
      zone.status === "active" &&
      (!env.CLOUDFLARE_ACCOUNT_ID || zone.account.id === env.CLOUDFLARE_ACCOUNT_ID),
  );
  if (zones.length !== 1)
    throw new Error("Cannot uniquely identify the active zone; no token was created.");
  const [zone] = zones;
  const account = zone.account.id;
  const accountEnv = { ...env, CLOUDFLARE_ACCOUNT_ID: account };
  const groups = cfJSON(cf, accountEnv, ["accounts", "tokens", "permission-groups", "list"]);
  const policy = (names, scope, resource) => ({
    effect: "allow",
    resources: { [`${scope}.${resource}`]: "*" },
    permission_groups: names.map((name) => {
      const group = groups.find((item) => item.name === name && item.scopes.includes(scope));
      if (!group) throw new Error(`Unknown Cloudflare permission group: ${name}`);
      return { id: group.id };
    }),
  });
  const expires = new Date(now() + days * DAY).toISOString().replace(/\.\d{3}Z$/, "Z");
  const body = {
    name: `ama-deploy ${hostname()} until ${expires.slice(0, 10)}`,
    expires_on: expires,
    policies: [
      policy(ACCOUNT_PERMISSIONS, "com.cloudflare.api.account", account),
      policy(ZONE_PERMISSIONS, "com.cloudflare.api.account.zone", zone.id),
    ],
  };
  const created = cfJSON(cf, accountEnv, [
    "accounts",
    "tokens",
    "create",
    "--body",
    JSON.stringify(body),
  ]);
  if (!created.value) throw new Error("Cloudflare did not return the new token value.");
  return { account, id: created.id, token: created.value, name: body.name, grants: GRANTS };
}

function deleteToken(cf, env, { account, id }) {
  try {
    cf(
      ".",
      ["accounts", "tokens", "delete", id, "--force"],
      { ...env, CLOUDFLARE_API_TOKEN: "", CLOUDFLARE_ACCOUNT_ID: account },
      { capture: true },
    );
  } catch {
    // Already deleted or expired: nothing depends on it.
  }
}

/** True when Cloudflare accepts the token and it is not about to expire. */
async function usable({ account, token }, { fetch, now, margin }) {
  const api = new Cloudflare({
    env: { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token },
    fetch,
  });
  try {
    const info = await api.get(api.accountPath("/tokens/verify"));
    return (
      info?.status === "active" &&
      (!info.expires_on || Date.parse(info.expires_on) - now() > margin)
    );
  } catch (error) {
    // Only a rejection justifies a new token; an outage does not.
    if (/HTTP (400|401|403)\b/.test(error.message)) return false;
    throw error;
  }
}

export async function storedToken(
  infra,
  { env, fetch = globalThis.fetch, cf = runCF, store = keychain(), now = Date.now, wait = sleep },
) {
  const saved = store.read();
  if (
    saved?.grants === GRANTS &&
    (!env.CLOUDFLARE_ACCOUNT_ID || saved.account === env.CLOUDFLARE_ACCOUNT_ID) &&
    (await usable(saved, { fetch, now, margin: RENEW_BEFORE_DAYS * DAY }))
  )
    return saved;
  const issued = await issueToken(infra, { env, cf, now });
  store.write(issued);
  console.log(`Created Cloudflare API token "${issued.name}" and saved it in the macOS Keychain.`);
  if (saved?.id) deleteToken(cf, env, saved);
  // A new token can take a few seconds to be accepted everywhere.
  for (let attempt = 1; !(await usable(issued, { fetch, now, margin: 0 })); attempt += 1) {
    if (attempt === 10) throw new Error("The new API token is not active yet; run the command again.");
    await wait(2000);
  }
  return issued;
}

export async function connectCloudflare(
  infra,
  { env = process.env, fetch = globalThis.fetch, platform = process.platform, ...options } = {},
) {
  if (env.CLOUDFLARE_API_TOKEN || env.CI || platform !== "darwin")
    return Cloudflare.connect(infra, { env, fetch });
  const { account, token } = await storedToken(infra, { env, fetch, ...options });
  return Cloudflare.connect(infra, {
    env: { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token },
    fetch,
  });
}
