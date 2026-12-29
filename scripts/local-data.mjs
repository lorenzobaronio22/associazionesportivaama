import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { chmodSync, closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { createConnection } from "node:net";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { DatabaseSync, backup } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { Cloudflare } from "./cloudflare/client.mjs";
import { ROOT, loadInfrastructure, writeProductionConfig } from "./cloudflare/config.mjs";
import { wranglerCommand } from "./cloudflare/commands.mjs";

const api = resolve(ROOT, "api");
const snapshots = resolve(api, "backups/snapshots");
const state = resolve(api, ".wrangler/state");
const stamp = () => `${new Date().toISOString().replaceAll(/[:.]/g, "-")}-${randomUUID().slice(0, 8)}`;
const quote = name => `"${name.replaceAll('"', '""')}"`;

export function acquireLocalDataLock(directory = resolve(api, ".wrangler")) {
  mkdirSync(directory, { recursive: true });
  const file = resolve(directory, "local-data.lock");
  let fd;
  try { fd = openSync(file, "wx", 0o600); }
  catch (error) {
    if (error.code !== "EEXIST") throw error;
    throw new Error(`Local API/restore lock exists: ${file}. Stop dev first. After a crash, confirm the recorded PID is no longer running before removing this lock.`);
  }
  const owner = `${process.pid} ${randomUUID()}\n`;
  try { writeFileSync(fd, owner); } finally { closeSync(fd); }
  return () => {
    if (existsSync(file) && readFileSync(file, "utf8") === owner) rmSync(file);
  };
}

function run(args, env = process.env) {
  const command = wranglerCommand("api", args);
  const result = spawnSync(process.execPath, [command.executable, ...command.args], {
    cwd: command.cwd,
    env: { ...env, WRANGLER_SEND_METRICS: "false" },
    stdio: ["ignore", "pipe", "pipe"],
    encoding: "utf8",
    maxBuffer: 8 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  // CLI output can contain SQL/data. Never print it on failure.
  if (result.status !== 0) throw new Error(`Wrangler ${args.slice(0, 3).join(" ")} failed (exit ${result.status}); local data was not replaced.`);
}

export function validateDatabase(db) {
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(row => row.name);
  if (!["user", "members", "d1_migrations"].every(name => tables.includes(name)))
    throw new Error("Not an ama snapshot: management/auth tables or migration history missing.");
  if (db.prepare("PRAGMA integrity_check").get().integrity_check !== "ok")
    throw new Error("SQLite integrity check failed.");
  if (db.prepare("PRAGMA foreign_key_check").all().length)
    throw new Error("Snapshot contains broken foreign keys.");
  return Object.fromEntries(tables.map(table => [table, db.prepare(`SELECT count(*) AS n FROM ${quote(table)}`).get().n]));
}

export function loadDump(sql, file) {
  const db = new DatabaseSync(file, { enableForeignKeyConstraints: false });
  try {
    db.exec(sql);
    validateDatabase(db);
    return db;
  } catch {
    db.close();
    throw new Error("Snapshot SQL import or integrity validation failed; source and local database were not changed.");
  }
}

export function readSnapshot(file) {
  const contents = readFileSync(file);
  const manifestFile = resolve(dirname(file), "manifest.json");
  if (existsSync(manifestFile)) {
    const manifest = JSON.parse(readFileSync(manifestFile, "utf8"));
    if (manifest.version !== 1 || manifest.database !== "ama" ||
        manifest.sha256 !== createHash("sha256").update(contents).digest("hex"))
      throw new Error("Snapshot manifest/checksum mismatch; refusing restore.");
  } else {
    console.warn("No manifest: validating this backup by schema, integrity and foreign keys.");
  }
  return contents;
}

export function checkSnapshot(file) {
  const contents = readSnapshot(file);
  const sqlite = contents.subarray(0, 16).toString() === "SQLite format 3\u0000";
  const directory = mkdtempSync(resolve(tmpdir(), "ama-check-"));
  try {
    const db = sqlite ? new DatabaseSync(file, { readOnly: true }) : loadDump(contents.toString("utf8"), resolve(directory, "check.sqlite"));
    try { return validateDatabase(db); } finally { db.close(); }
  } finally { rmSync(directory, { recursive: true, force: true }); }
}

export function clearLocalAuth(db) {
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(row => row.name);
  db.exec("PRAGMA foreign_keys=OFF; BEGIN");
  try {
    for (const table of tables) {
      if (["session", "verification", "jwks"].includes(table) || table.startsWith("oauth_"))
        db.exec(`DELETE FROM ${quote(table)}`);
    }
    if (tables.includes("account")) {
      db.exec("UPDATE account SET access_token=NULL, refresh_token=NULL, id_token=NULL");
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

function d1File(persist) {
  const folder = resolve(persist, "v3/d1/miniflare-D1DatabaseObject");
  const files = existsSync(folder) ? readdirSync(folder).filter(name => name.endsWith(".sqlite") && !name.startsWith("metadata")) : [];
  if (files.length === 1) return resolve(folder, files[0]);
  // Old Wrangler bindings can leave multiple databases in the same directory.
  // Address the configured binding through Wrangler, never guess from filenames.
  const marker = `__ama_restore_${randomUUID().replaceAll("-", "")}`;
  run(["d1", "execute", "ama", "--local", "--persist-to", persist, "--command", `CREATE TABLE ${quote(marker)} (id INTEGER)`]);
  try {
    const matches = files.filter(file => {
      const db = new DatabaseSync(resolve(folder, file), { readOnly: true });
      try { return !!db.prepare("SELECT 1 FROM sqlite_master WHERE name=?").get(marker); }
      finally { db.close(); }
    });
    if (matches.length !== 1) throw new Error("Cannot identify the configured local ama database safely.");
    return resolve(folder, matches[0]);
  } finally {
    run(["d1", "execute", "ama", "--local", "--persist-to", persist, "--command", `DROP TABLE ${quote(marker)}`]);
  }
}

async function assertStopped() {
  const running = await new Promise((accept, reject) => {
    const socket = createConnection({ host: "127.0.0.1", port: 8787 });
    socket.once("connect", () => { socket.destroy(); accept(true); });
    socket.once("error", error => error.code === "ECONNREFUSED" ? accept(false) : reject(error));
  });
  if (running) throw new Error("Stop npm run dev / dev:api before replacing local D1.");
}

export async function snapshotProduction() {
  const infra = loadInfrastructure();
  const cf = await Cloudflare.connect(infra);
  const databases = (await cf.list(cf.accountPath("/d1/database"))).filter(db => db.name === "ama");
  if (databases.length !== 1) throw new Error("Expected exactly one production database named ama.");
  const config = writeProductionConfig(infra, databases[0].uuid);
  const directory = resolve(snapshots, stamp());
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const file = resolve(directory, "ama.sql");
  console.log("Exporting production ama (read-only export; no migration/deployment)...");
  run(["d1", "export", "ama", "--remote", "--config", config, "--output", file], cf.deploymentEnv());
  chmodSync(file, 0o600);
  const sql = readFileSync(file, "utf8");
  const checkFile = resolve(directory, "check.sqlite");
  let tables;
  try {
    const db = loadDump(sql, checkFile);
    try { tables = validateDatabase(db); } finally { db.close(); }
  } finally {
    rmSync(checkFile, { force: true });
  }
  const commit = spawnSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8" });
  if (commit.error || commit.status !== 0) throw new Error("Export saved, but could not record the checkout commit; snapshot manifest was not created.");
  writeFileSync(resolve(directory, "manifest.json"), JSON.stringify({
    version: 1, database: "ama", exported_at: new Date().toISOString(),
    sha256: createHash("sha256").update(sql).digest("hex"),
    commit: commit.stdout.trim(), tables,
  }, null, 2), { mode: 0o600, flag: "wx" });
  console.log(`Validated snapshot: ${file}\nContains private production data. Do not commit or share it.`);
  return file;
}

export async function restoreSnapshot(file, replace) {
  if (!replace) throw new Error("Restore replaces local D1. Pass --replace explicitly; an automatic SQLite backup is made first.");
  const release = acquireLocalDataLock();
  try { await restoreLocal(file); } finally { release(); }
}

async function restoreLocal(file) {
  await assertStopped();
  file = resolve(file);
  const contents = readSnapshot(file);
  const sqlite = contents.subarray(0, 16).toString() === "SQLite format 3\u0000";
  mkdirSync(resolve(api, ".wrangler"), { recursive: true });
  const stage = mkdtempSync(resolve(api, ".wrangler/restore-"));
  chmodSync(stage, 0o700);
  let install;
  try {
    run(["d1", "execute", "ama", "--local", "--persist-to", stage, "--command", "SELECT 1"]);
    const stagedFile = d1File(stage);
    rmSync(stagedFile);
    if (sqlite) {
      const source = new DatabaseSync(file, { readOnly: true });
      try { await backup(source, stagedFile); } finally { source.close(); }
    }
    const staged = sqlite ? new DatabaseSync(stagedFile) : loadDump(contents.toString("utf8"), stagedFile);
    try {
      validateDatabase(staged);
      const known = readdirSync(resolve(api, "drizzle/migrations")).filter(name => name.endsWith(".sql"));
      const applied = staged.prepare("SELECT name FROM d1_migrations ORDER BY id").all().map(row => row.name);
      if (applied.some(name => !known.includes(name)))
        throw new Error("Snapshot has migrations unknown to this checkout; use the matching code version.");
      clearLocalAuth(staged);
      validateDatabase(staged);
    } finally { staged.close(); }
    // Let Wrangler apply pending migrations to the disposable copy, not live local D1.
    run(["d1", "migrations", "apply", "ama", "--local", "--persist-to", stage]);
    const ready = new DatabaseSync(stagedFile);
    try {
      const counts = validateDatabase(ready);
      await assertStopped();
      run(["d1", "execute", "ama", "--local", "--persist-to", state, "--command", "SELECT 1"]);
      const target = d1File(state);
      const directory = resolve(snapshots, `before-restore-${stamp()}`);
      mkdirSync(directory, { recursive: true, mode: 0o700 });
      const previous = new DatabaseSync(target);
      try {
        previous.exec("PRAGMA wal_checkpoint(TRUNCATE)");
        await backup(previous, resolve(directory, "ama.sqlite"));
        chmodSync(resolve(directory, "ama.sqlite"), 0o600);
      } finally { previous.close(); }
      install = `${target}.install-${randomUUID()}`;
      await backup(ready, install);
      chmodSync(install, 0o600);
      await assertStopped();
      renameSync(install, target);
      console.log(`Local D1 restored and migrated (${Object.keys(counts).length} tables).\nPrevious local data: ${directory}/ama.sqlite`);
      console.log("Users/password hashes and business/form data preserved; sessions, reset tokens, OAuth registrations/tokens and JWKS cleared locally. Sign in again or use local password reset.");
    } finally { ready.close(); }
  } finally {
    if (install) rmSync(install, { force: true });
    rmSync(stage, { recursive: true, force: true });
  }
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (!["snapshot", "restore", "pull", "check"].includes(command) ||
      args.some(arg => arg.startsWith("--") && arg !== "--replace") ||
      (args.includes("--replace") && !["restore", "pull"].includes(command)) ||
      args.filter(arg => arg !== "--replace").length !== (["restore", "check"].includes(command) ? 1 : 0)) {
    throw new Error("Usage: local-data.mjs snapshot | check <backup> | restore <backup> --replace | pull --replace");
  }
  if (command === "check") console.log(`Validated backup (${Object.keys(checkSnapshot(resolve(args[0]))).length} tables).`);
  if (command === "snapshot") await snapshotProduction();
  if (command === "restore") await restoreSnapshot(args.find(arg => arg !== "--replace"), args.includes("--replace"));
  if (command === "pull") {
    if (!args.includes("--replace")) throw new Error("Pass --replace to back up and replace local D1; stop dev first.");
    await assertStopped();
    await restoreSnapshot(await snapshotProduction(), true);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
