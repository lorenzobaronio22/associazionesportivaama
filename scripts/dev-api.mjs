import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "node:net";
import { readConfig } from "./cloudflare/config.mjs";
import { resolveLocalBin } from "./local-bin.mjs";
import { createInbox } from "./local-inbox.mjs";
import { acquireLocalDataLock } from "./local-data.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const api = resolve(root, "api");
const directory = resolve(api, ".wrangler/local");
const configPath = resolve(directory, "wrangler.json");
const state = resolve(api, ".wrangler/state");
const wrangler = resolveLocalBin("wrangler", "wrangler", api);
const args = process.argv.slice(2);

async function assertFree(port) {
  const server = createServer();
  await new Promise((accept, reject) => {
    server.once("error", () => reject(new Error(`127.0.0.1:${port} is already in use; stop that server first.`)));
    server.listen(port, "127.0.0.1", accept);
  });
  await new Promise((accept, reject) => server.close(error => error ? reject(error) : accept()));
}

try {
  if (args.length === 1 && args[0] === "--check-ports") {
    if (existsSync(resolve(api, ".wrangler/local-data.lock")))
      throw new Error("Local API/restore lock exists. Stop the running local operation first; see README for crash recovery.");
    for (const port of [8787, 8790, 5173, 4321]) await assertFree(port);
    process.exit(0);
  }
  if (JSON.stringify(args) !== JSON.stringify(["--ip", "127.0.0.1", "--port", "8787"]))
    throw new Error("Local API uses fixed loopback ports; use npm run dev:api without Wrangler overrides.");
  const release = acquireLocalDataLock();
  process.once("exit", release);
  await assertFree(8787);
  await assertFree(8790);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const secretFile = resolve(directory, "auth-secret");
  if (!existsSync(secretFile)) writeFileSync(secretFile, randomBytes(48).toString("base64url"), { mode: 0o600, flag: "wx" });
  const config = readConfig(resolve(api, "wrangler.jsonc"));
  delete config.$schema;
  config.main = resolve(api, config.main);
  config.tsconfig = relative(directory, resolve(api, "tsconfig.worker.json"));
  config.d1_databases = config.d1_databases.map(db => ({
    ...db, migrations_dir: resolve(api, db.migrations_dir),
  }));
  config.vars = {
    LOCAL_API_ORIGIN: "http://127.0.0.1:8787",
    LOCAL_EMAIL_ORIGIN: "http://127.0.0.1:8790",
    TURNSTILE_SECRET_KEY: "1x0000000000000000000000000000000AA",
    ALLOWED_EMAILS: "",
  };
  writeFileSync(configPath, JSON.stringify(config, null, 2), { mode: 0o600 });
  writeFileSync(resolve(directory, ".dev.vars"), `BETTER_AUTH_SECRET=${readFileSync(secretFile, "utf8")}\n`, { mode: 0o600 });
  // Do not load .dev.vars/.env or inherit production credentials into local bindings.
  const env = {
    ...process.env,
    CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: "false",
    CLOUDFLARE_INCLUDE_PROCESS_ENV: "false",
    WRANGLER_SEND_METRICS: "false",
  };
  const migrated = spawnSync(process.execPath, [wrangler, "d1", "migrations", "apply", "ama", "--local",
    "--config", configPath, "--persist-to", state], { cwd: directory, env, stdio: ["ignore", "inherit", "inherit"] });
  if (migrated.error) throw migrated.error;
  if (migrated.status !== 0) throw new Error("Local D1 migration failed; API was not started.");
  const inbox = createInbox();
  await new Promise((accept, reject) => {
    inbox.once("error", reject);
    inbox.listen(8790, "127.0.0.1", accept);
  });
  console.log("Local email inbox: http://127.0.0.1:8790 — NO external mail; Turnstile uses official test keys.");
  console.log("Cron recovery: curl 'http://127.0.0.1:8787/__scheduled?cron=*/5+*+*+*+*'");
  const child = spawn(process.execPath, [wrangler, "dev", "--local", "--config", configPath,
    "--persist-to", state, "--test-scheduled", ...args], { cwd: directory, env, stdio: "inherit" });
  let stopping = false;
  const stop = signal => {
    if (stopping) return;
    stopping = true;
    child.kill(signal);
    inbox.close();
  };
  process.on("SIGINT", () => stop("SIGINT"));
  process.on("SIGTERM", () => stop("SIGTERM"));
  child.once("error", error => { console.error(error.message); inbox.close(); process.exitCode = 1; });
  child.once("exit", code => { inbox.close(); process.exitCode = stopping ? 0 : (code ?? 1); });
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
