#!/usr/bin/env node
/**
 * Checks a `npm run db:backup` dump: loads it into `backups/<name>.sqlite`,
 * prints the row count of every table and verifies its foreign keys.
 *
 * `--dev` also replaces the local dev database in `.wrangler/state`, so
 * `npm run dev` serves the backup. That has no undo: stop the dev server first.
 *
 * Local files only: no network, no credentials. It stays out of `npm run verify`
 * because a clone has no dump.
 *
 * Usage: node scripts/restore-backup-local.mjs [dump.sql] [--out file.sqlite] [--dev]
 * Without a dump it takes the newest `backups/*.sql`.
 */
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const backups = join(root, "backups");
const devD1 = join(root, ".wrangler", "state", "v3", "d1", "miniflare-D1DatabaseObject");

const argv = process.argv.slice(2);
const intoDev = argv.includes("--dev");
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
rmSync(devD1, { recursive: true, force: true });
const made = spawnSync("npx", ["wrangler", "d1", "execute", "iam-app", "--local", "--command", "select 1"], {
  cwd: root,
  stdio: ["ignore", "ignore", "inherit"],
});
if (made.status !== 0) {
  console.error("could not create the local dev database, so nothing was replaced");
  process.exit(made.status ?? 1);
}

const name = readdirSync(devD1).find((file) => file.endsWith(".sqlite") && !file.startsWith("metadata"));
if (!name) {
  console.error(`no local database appeared in ${devD1}`);
  process.exit(1);
}
const dev = load(join(devD1, name), sql);

// Better Auth encrypts the JWKS private key with BETTER_AUTH_SECRET, so this
// dump carries a key only the production secret can read: local sign-in fails
// with "Failed to decrypt private key". Drop it and the local instance makes a
// fresh key pair on the next request.
const hasJwks = dev.prepare("select count(*) as n from sqlite_master where type = 'table' and name = 'jwks'").get().n > 0;
if (hasJwks) dev.exec("delete from jwks");

const devOk = summarise(dev);
dev.close();
if (hasJwks) console.log("jwks cleared: a new key pair is made with your local BETTER_AUTH_SECRET.");

console.log("`npm run dev` now serves this backup.");
console.log("Empty local database again: rm -rf .wrangler/state && npm run db:migrate:local");
process.exit(devOk ? 0 : 1);
