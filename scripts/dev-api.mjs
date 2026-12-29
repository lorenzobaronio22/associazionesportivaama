import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer as createPortProbe } from "node:net";
import { resolve } from "node:path";
import { createServer } from "vite-plus";
import { ROOT } from "./cloudflare/config.mjs";
import { createInbox } from "./local-inbox.mjs";
import { acquireLocalDataLock, adoptWranglerState, applyLocalMigrations } from "./local-data.mjs";

const api = resolve(ROOT, "api");
const directory = resolve(api, ".cloudflare/local");
const args = process.argv.slice(2);

async function assertFree(port) {
  const server = createPortProbe();
  await new Promise((accept, reject) => {
    server.once("error", () => reject(new Error(`127.0.0.1:${port} is already in use; stop that server first.`)));
    server.listen(port, "127.0.0.1", accept);
  });
  await new Promise((accept, reject) => server.close(error => error ? reject(error) : accept()));
}

try {
  if (args.length === 1 && args[0] === "--check-ports") {
    if (existsSync(resolve(api, ".cloudflare/local-data.lock")))
      throw new Error("Local API/restore lock exists. Stop the running local operation first; see README for crash recovery.");
    for (const port of [8787, 8790, 5173, 4321]) await assertFree(port);
    process.exit(0);
  }
  if (args.length)
    throw new Error("Local API uses fixed loopback ports; use npm run dev:api without overrides.");
  const release = acquireLocalDataLock();
  process.once("exit", release);
  await assertFree(8787);
  await assertFree(8790);
  adoptWranglerState();
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const secretFile = resolve(directory, "auth-secret");
  if (!existsSync(secretFile)) writeFileSync(secretFile, randomBytes(48).toString("base64url"), { mode: 0o600, flag: "wx" });
  // Never inherit production credentials or .env values into local bindings.
  delete process.env.CLOUDFLARE_API_TOKEN;
  delete process.env.CLOUDFLARE_ACCOUNT_ID;
  Object.assign(process.env, {
    AMA_LOCAL_AUTH_SECRET: readFileSync(secretFile, "utf8"),
    CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: "false",
    CLOUDFLARE_INCLUDE_PROCESS_ENV: "false",
    CF_SEND_TELEMETRY: "false",
  });
  applyLocalMigrations();
  const inbox = createInbox();
  await new Promise((accept, reject) => {
    inbox.once("error", reject);
    inbox.listen(8790, "127.0.0.1", accept);
  });
  console.log("Local email inbox: http://127.0.0.1:8790 — NO external mail; Turnstile uses official test keys.");
  let server;
  try {
    process.chdir(api);
    server = await createServer({ root: api, mode: "development" });
    await server.listen();
  } catch (error) {
    inbox.close();
    throw error;
  }
  server.printUrls();
  console.log("Cron recovery: curl 'http://127.0.0.1:8787/cdn-cgi/local/scheduled?cron=*/5+*+*+*+*'");
  let stopping = false;
  const stop = async () => {
    if (stopping) return;
    stopping = true;
    inbox.close();
    try { await server.close(); } finally { process.exit(0); }
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
