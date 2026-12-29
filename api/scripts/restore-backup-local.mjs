#!/usr/bin/env node
/**
 * Checks a `npm run db:backup` dump: loads it into `backups/<name>.sqlite`,
 * prints the row count of every table and verifies its foreign keys.
 *
 * `--dev` also replaces the local dev database in `.wrangler/state`, so
 * `npm run dev` serves the backup, and names any migration the dump has not
 * applied yet. That has no undo: stop the dev server first.
 *
 * Local files only: no network, no credentials. It stays out of `npm run verify`
 * because a clone has no dump.
 *
 * `--clear-keys` drops only the `jwks` rows from the local dev database, for a
 * restore loaded another way: sign-in fails with "Failed to decrypt private key"
 * until they are gone. Stop `npm run dev` first, the same as `--dev`.
 *
 * Usage: node scripts/restore-backup-local.mjs [dump.sql] [--out file.sqlite]
 *        [--dev] [--clear-keys]
 * Without a dump it takes the newest `backups/*.sql`.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { resolveLocalBin } from "../../scripts/local-bin.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const backups = join(root, "backups");
const devD1 = join(root, ".wrangler", "state", "v3", "d1", "miniflare-D1DatabaseObject");

const argv = process.argv.slice(2);
const intoDev = argv.includes("--dev");
const clearKeysOnly = argv.includes("--clear-keys");
const outAt = argv.indexOf("--out");
const outFlag = outAt === -1 ? undefined : argv[outAt + 1];
const dumpArg = argv.find((arg, i) => !arg.startsWith("--") && i !== outAt + 1);

/** Newest dump in `backups/`, so the common case needs no argument. */
function newestDump() {
  const dumps = readdirSync(backups)
    .filter((name) => name.endsWith(".sql"))
    .map((name) => ({ name, at: statSync(join(backups, name)).mtimeMs }))
    .sort((a, b) => b.at - a.at);
  return dumps[0] && join(backups, dumps[0].name);
}

/** The sqlite file wrangler keeps the local dev database in, if it exists yet. */
function localDevFile() {
  if (!existsSync(devD1)) return undefined;
  const names = readdirSync(devD1).filter((file) => file.endsWith(".sqlite") && !file.startsWith("metadata"));
  if (names.length === 1) return join(devD1, names[0]);
  // Identify the application database by its schema rather than guessing from
  // directory order.
  const iam = names.filter((name) => {
    const db = new DatabaseSync(join(devD1, name), { readOnly: true });
    try {
      return !!db.prepare("select 1 from sqlite_master where type = 'table' and name = 'user'").get();
    } finally { db.close(); }
  });
  if (iam.length !== 1) {
    console.error("Cannot identify the local ama D1 safely. Apply the database migrations first.");
    return undefined;
  }
  return join(devD1, iam[0]);
}

/**
 * Better Auth encrypts the JWKS private key with BETTER_AUTH_SECRET, so a dump's
 * key cannot be read on this machine: sign-in fails with "Failed to decrypt
 * private key". Dropped, the next request makes a fresh key pair.
 */
function clearJwks(db) {
  const exists = db.prepare("select 1 from sqlite_master where type = 'table' and name = 'jwks'").get();
  return exists ? db.prepare("delete from jwks").run().changes : 0;
}

/** One message for both paths: how many keys went, and why that is safe. */
function reportJwks(removed) {
  console.log(
    removed > 0
      ? `jwks cleared (${removed} key(s)): a new key pair is made with your local BETTER_AUTH_SECRET.`
      : "no jwks key to clear.",
  );
}

/**
 * `d1 export` writes some INSERTs before the table they point at (`session`
 * before `user`), so the dump only loads with foreign keys off. They are
 * checked once every row is in, in `summarise`.
 */
function load(file, sql) {
  const db = new DatabaseSync(file, { enableForeignKeyConstraints: false });
  try {
    db.exec(sql);
  } catch (error) {
    console.error(`the dump did not load into ${file}: ${error.message}`);
    process.exit(1);
  }
  return db;
}

/** Migration files in `drizzle/migrations` that this database has not recorded yet. */
function pendingMigrations(db) {
  const applied = new Set();
  const hasTable = db
    .prepare("select 1 from sqlite_master where type = 'table' and name = 'd1_migrations'")
    .get();
  if (hasTable) {
    for (const row of db.prepare("select name from d1_migrations").all()) applied.add(row.name);
  }
  const dir = join(root, "drizzle", "migrations");
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith(".sql") && !applied.has(name))
    .sort();
}

/** Row count per table and the foreign-key check. False when the dump is not sound. */
function summarise(db) {
  const tables = db
    .prepare("select name from sqlite_master where type = 'table' and name not like 'sqlite_%' order by rowid")
    .all()
    .map((row) => row.name);
  if (tables.length === 0) {
    console.error("no tables in the dump: it is not a usable backup");
    return false;
  }

  let total = 0;
  for (const table of tables) {
    const { rows } = db.prepare(`select count(*) as rows from "${table}"`).get();
    total += rows;
    console.log(`  ${String(rows).padStart(7)}  ${table}`);
  }
  const orphans = db.prepare("PRAGMA foreign_key_check").all();

  console.log(`${tables.length} table(s), ${total} row(s)`);
  if (orphans.length > 0) {
    console.error(`${orphans.length} row(s) point at a missing row: ${JSON.stringify(orphans[0])}`);
    return false;
  }
  console.log("foreign keys: ok");
  return true;
}

if (clearKeysOnly) {
  const file = localDevFile();
  if (!file) {
    console.error(`no local database in ${devD1}: run \`npm run dev\` or \`--dev\` first`);
    process.exit(1);
  }
  console.warn("--clear-keys writes to the local dev database: stop `npm run dev` first, a running server holds it open.");
  const db = new DatabaseSync(file);
  const removed = clearJwks(db);
  db.close();
  reportJwks(removed);
  process.exit(0);
}

const dump = dumpArg ? resolve(dumpArg) : newestDump();
if (!dump) {
  console.error("no dump found: run `npm run db:backup` first, or pass a .sql path");
  process.exit(1);
}
const sql = readFileSync(dump, "utf8");
const out = outFlag ? resolve(outFlag) : join(dirname(dump), basename(dump).replace(/\.sql$/, ".sqlite"));

console.log(`dump: ${dump}`);
// The checked file is derived from the dump, and a second load into an existing
// one would hit "table already exists": start from nothing every time.
rmSync(out, { force: true });
const checked = load(out, sql);
const ok = summarise(checked);
checked.close();
console.log(`check file: ${out}`);
if (!ok) process.exit(1);
if (!intoDev) process.exit(0);

console.warn("");
console.warn("--dev REPLACES the local dev database in .wrangler/state with this dump.");
console.warn("There is no undo. Stop `npm run dev` first: a running server holds it open.");

// Wrangler picks the file name itself, so let it create an empty database and
// load into that one: guessing the name is the only fragile part.
const made = spawnSync(process.execPath, [resolveLocalBin("wrangler", "wrangler", root), "d1", "execute", "ama", "--local", "--command", "select 1"], {
  cwd: root,
  stdio: ["ignore", "ignore", "inherit"],
});
if (made.status !== 0) {
  console.error("could not create the local dev database, so nothing was replaced");
  process.exit(made.status ?? 1);
}

const file = localDevFile();
if (!file) {
  console.error(`no local database appeared in ${devD1}`);
  process.exit(1);
}
// Stop the dev server first. Remove only the identified IAM database files;
// never clear the shared D1 directory, which also holds form requests.
for (const suffix of ["", "-shm", "-wal"]) rmSync(`${file}${suffix}`, { force: true });
const dev = load(file, sql);

const removedKeys = clearJwks(dev);
const devOk = summarise(dev);
const pending = pendingMigrations(dev);
dev.close();
reportJwks(removedKeys);

console.log("`npm run dev` now serves this backup.");
console.log("Empty local database again: rm -rf .wrangler/state && npm run db:migrate:local");
if (pending.length > 0) {
  console.warn("");
  console.warn(`${pending.length} migration(s) pending on this dump: ${pending.join(", ")}`);
  console.warn("Run `npm run db:migrate:local` before `npm run dev`.");
}
process.exit(devOk ? 0 : 1);
