#!/usr/bin/env node
/**
 * Offline preparation for the legacy -> ama D1 data migration.
 *
 * It keeps only INSERT rows from the legacy management and form snapshots,
 * reorders tables so foreign keys resolve, drops schema/d1_migrations rows, and
 * verifies the result in memory against the committed ama migrations before
 * writing the SQL and its count manifest. No network, no credentials and no
 * writes outside the output directory.
 */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const TABLE_ORDER = [
  "user",
  "members",
  "services",
  "card_numerators",
  "session",
  "account",
  "verification",
  "jwks",
  "oauth_client",
  "oauth_resource",
  "oauth_client_resource",
  "oauth_refresh_token",
  "oauth_access_token",
  "oauth_consent",
  "oauth_client_assertion",
  "member_cards",
  "editions",
  "edition_links",
  "participations",
  "audit_log",
  "form_requests",
];
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const TABLES = new Set(TABLE_ORDER);
const IGNORED_TABLES = new Set(["d1_migrations", "sqlite_sequence"]);

function splitStatements(sql) {
  const statements = [];
  let current = "";
  let quoted = false;
  for (let index = 0; index < sql.length; index += 1) {
    const char = sql[index];
    if (quoted) {
      current += char;
      if (char === "'") {
        if (sql[index + 1] === "'") {
          current += "'";
          index += 1;
        } else quoted = false;
      }
      continue;
    }
    if (char === "'") {
      quoted = true;
      current += char;
    } else if (char === ";") {
      if (current.trim()) statements.push(`${current.trim()};`);
      current = "";
    } else current += char;
  }
  if (current.trim()) statements.push(`${current.trim()};`);
  return statements;
}

function stripComments(statement) {
  return statement.replace(/^(?:\s*--[^\n]*(?:\n|$))+/u, "").trim();
}

function insertTable(statement) {
  const match = /^INSERT\s+INTO\s+(?:"([^"]+)"|`([^`]+)`|([A-Za-z_][A-Za-z0-9_]*))/i.exec(statement);
  if (!match) return null;
  return (match[1] ?? match[2] ?? match[3]).toLowerCase();
}

export function prepareDataMigration({ iamSql, formsSql }) {
  if (!/CREATE\s+TABLE[^;]*["`]?(?:members|user)["`]?/i.test(iamSql))
    throw new Error("The iam snapshot does not contain the management schema; check --iam");
  if (!/CREATE\s+TABLE[^;]*["`]?form_requests["`]?/i.test(formsSql))
    throw new Error("The forms snapshot does not contain form_requests; check --forms");
  const rows = new Map(TABLE_ORDER.map((table) => [table, []]));
  for (const [label, sql] of [
    ["iam", iamSql],
    ["forms", formsSql],
  ]) {
    for (const raw of splitStatements(sql)) {
      const statement = stripComments(raw);
      if (!statement) continue;
      if (/^(?:CREATE|PRAGMA|BEGIN|COMMIT)\b/i.test(statement)) continue;
      if (/^DELETE\s+FROM\s+(?:"sqlite_sequence"|sqlite_sequence)\b/i.test(statement)) continue;
      const table = insertTable(statement);
      if (!table) throw new Error(`${label}: unexpected SQL statement: ${statement.slice(0, 60)}`);
      if (IGNORED_TABLES.has(table)) continue;
      if (!TABLES.has(table))
        throw new Error(`${label}: unexpected table in snapshot: ${table}; refusing to drop data`);
      if (label === "forms" && table !== "form_requests")
        throw new Error(`forms snapshot unexpectedly contains management table ${table}`);
      if (label === "iam" && table === "form_requests")
        throw new Error("iam snapshot unexpectedly contains form_requests rows");
      rows.get(table).push(statement);
    }
  }
  const parts = [
    "PRAGMA defer_foreign_keys = TRUE;",
    ...TABLE_ORDER.flatMap((table) => rows.get(table)),
    // Old queued email IDs do not exist in the new queue. Keep pending rows and
    // let the scheduled outbox handler enqueue them again with the same idempotency key.
    "UPDATE form_requests SET last_enqueued_at = NULL WHERE status = 'pending' AND last_enqueued_at IS NOT NULL;",
  ];
  return {
    sql: `${parts.join("\n")}\n`,
    counts: Object.fromEntries(TABLE_ORDER.map((table) => [table, rows.get(table).length])),
  };
}

export function verifyPreparedSql(sql, counts, migrationsDir) {
  const database = new DatabaseSync(":memory:");
  try {
    const journal = JSON.parse(readFileSync(join(migrationsDir, "meta/_journal.json"), "utf8"));
    for (const { tag } of journal.entries) {
      for (const part of readFileSync(join(migrationsDir, `${tag}.sql`), "utf8").split(
        "--> statement-breakpoint",
      )) {
        if (part.trim()) database.exec(part);
      }
    }
    database.exec(sql);
    const actual = {};
    for (const table of Object.keys(counts)) {
      actual[table] = database.prepare(`SELECT COUNT(*) AS n FROM "${table}"`).get().n;
      if (actual[table] !== counts[table])
        throw new Error(`Local verification failed for ${table}: expected ${counts[table]}, got ${actual[table]}`);
    }
    const orphans = database.prepare("PRAGMA foreign_key_check").all();
    if (orphans.length)
      throw new Error(`Local verification found ${orphans.length} foreign key violation(s)`);
    return actual;
  } finally {
    database.close();
  }
}

function sha256(text) {
  return createHash("sha256").update(text).digest("hex");
}

function main() {
  const args = process.argv.slice(2);
  const value = (name) => {
    const index = args.indexOf(name);
    if (index === -1 || !args[index + 1] || args[index + 1].startsWith("--"))
      throw new Error(`Missing ${name} <path>`);
    return resolve(args[index + 1]);
  };
  if (args.includes("--help") || !args.length) {
    console.log(
      "Usage: node scripts/data-migration.mjs --iam <old iam-app dump.sql> --forms <old form dump.sql> [--out <import.sql>]",
    );
    return;
  }
  const iamPath = value("--iam");
  const formsPath = value("--forms");
  const out = args.includes("--out")
    ? value("--out")
    : resolve(ROOT, ".verification/deployment/data-migration/import.sql");
  const iamSql = readFileSync(iamPath, "utf8");
  const formsSql = readFileSync(formsPath, "utf8");
  const { sql, counts } = prepareDataMigration({ iamSql, formsSql });
  verifyPreparedSql(sql, counts, resolve(ROOT, "api/drizzle/migrations"));
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, sql);
  const manifest = {
    version: 1,
    source: { iamSha256: sha256(iamSql), formsSha256: sha256(formsSql) },
    sqlSha256: sha256(sql),
    counts,
  };
  writeFileSync(join(dirname(out), "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`Prepared and locally verified ${out}`);
  for (const [table, count] of Object.entries(counts)) console.log(`${String(count).padStart(7)}  ${table}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  main();
