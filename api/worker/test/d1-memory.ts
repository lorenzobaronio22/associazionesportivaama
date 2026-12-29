/**
 * A D1-shaped database in this process, for tests that need real SQL.
 *
 * Node's built-in SQLite is the engine D1 runs, and the committed migrations
 * build the tables, so a numbering batch can be proven without a mock that only
 * repeats what we believe D1 does. Everything stays in memory: no network, no
 * local database state, so it can run inside `npm run verify`.
 */
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { createDb, type AppDb } from "../db";
import type { Env } from "../env";

const migrations = resolve(dirname(fileURLToPath(import.meta.url)), "../../drizzle/migrations");

type SqlValue = string | number | bigint | null | Uint8Array;

/** One statement, with the `bind`/`all`/`run`/`raw` calls Drizzle makes. */
function statement(database: DatabaseSync, sql: string, params: SqlValue[] = []) {
  /** Runs the statement: a SELECT or RETURNING gives rows, a plain write none. */
  const rows = (asArrays = false): unknown[] => {
    const prepared = database.prepare(sql);
    prepared.setReturnArrays(asArrays);
    // setReturnArrays switches the rows to arrays; the types do not model it.
    return prepared.all(...params) as unknown as unknown[];
  };

  return {
    bind: (...next: SqlValue[]) => statement(database, sql, next),
    all: async () => ({ results: rows() }),
    /** Drizzle reads a selected row by column position. */
    raw: async () => rows(true),
    async run() {
      rows();
      return { results: [] };
    },
  };
}

type PreparedStatement = ReturnType<typeof statement>;

/**
 * A fresh, migrated database plus the Drizzle handle the stores take.
 * `close` frees it: one test never shares a database with another.
 */
export function openMemoryDb(): { db: AppDb; binding: D1Database; close: () => void } {
  const database = new DatabaseSync(":memory:");

  // The committed migrations, in journal order: a copy of the schema would drift.
  const journal = JSON.parse(readFileSync(join(migrations, "meta/_journal.json"), "utf8")) as {
    entries: { tag: string }[];
  };
  for (const { tag } of journal.entries) {
    const script = readFileSync(join(migrations, `${tag}.sql`), "utf8");
    for (const part of script.split("--> statement-breakpoint")) {
      if (part.trim().length > 0) database.exec(part);
    }
  }

  const client = {
    prepare: (sql: string) => statement(database, sql),
    /** A batch is one transaction in D1, so a failure leaves nothing behind. */
    async batch(queries: PreparedStatement[]) {
      database.exec("begin");
      try {
        const results = [];
        for (const query of queries) results.push(await query.all());
        database.exec("commit");
        return results;
      } catch (error) {
        database.exec("rollback");
        throw error;
      }
    },
  };

  const env = { DB: client as unknown as D1Database } as unknown as Env;
  return { db: createDb(env), binding: env.DB, close: () => database.close() };
}
