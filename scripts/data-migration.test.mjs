import assert from "node:assert/strict";
import { resolve } from "node:path";
import { test } from "node:test";
import {
  prepareDataMigration,
  verifyPreparedSql,
} from "./data-migration.mjs";

const migrationsDir = resolve("api/drizzle/migrations");
const iamDump = `
PRAGMA defer_foreign_keys=TRUE;
CREATE TABLE IF NOT EXISTS "d1_migrations" (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP);
INSERT INTO "d1_migrations" ("id","name","applied_at") VALUES(1,'0000_past_sabretooth.sql','2026-11-28 16:16:46');
CREATE TABLE "members" ("id" text PRIMARY KEY NOT NULL, "name" text NOT NULL, "created_at" integer DEFAULT (unixepoch() * 1000) NOT NULL, "updated_at" integer DEFAULT (unixepoch() * 1000) NOT NULL, "ruolo" text DEFAULT 'socio' NOT NULL, "status" text DEFAULT 'attivo' NOT NULL, "whatsapp_group" integer DEFAULT false NOT NULL);
INSERT INTO "members" ("id","name") VALUES('m1','Alice');
CREATE TABLE "user" ("id" text PRIMARY KEY NOT NULL, "name" text NOT NULL, "email" text NOT NULL, "email_verified" integer DEFAULT false NOT NULL, "created_at" integer NOT NULL, "updated_at" integer NOT NULL);
INSERT INTO "user" ("id","name","email","email_verified","created_at","updated_at") VALUES('u1','Alice','alice@example.com',1,1,1);
CREATE TABLE "member_cards" ("id" text PRIMARY KEY NOT NULL, "member_id" text NOT NULL, "type" text NOT NULL, "tier" text, "card_number" text, "issued_on" text, "expires_on" text NOT NULL, "amount_cents" integer, "fee_cents" integer, "created_at" integer DEFAULT (unixepoch() * 1000) NOT NULL, "updated_at" integer DEFAULT (unixepoch() * 1000) NOT NULL, FOREIGN KEY ("member_id") REFERENCES "members"("id") ON UPDATE no action ON DELETE cascade);
INSERT INTO "member_cards" ("id","member_id","type","expires_on") VALUES('c1','m1','ama','2027-12-31');
INSERT INTO "sqlite_sequence" (name,seq) VALUES('d1_migrations',1);
`;
const formsDump = `
CREATE TABLE "d1_migrations" (id INTEGER PRIMARY KEY, name TEXT);
INSERT INTO "d1_migrations" (name) VALUES('0001_requests.sql');
CREATE TABLE "form_requests" ("id" text PRIMARY KEY NOT NULL, "project" text NOT NULL, "email" text NOT NULL, "name" text NOT NULL, "city" text, "news_opt_in" integer NOT NULL, "notice_version" text NOT NULL, "status" text DEFAULT 'pending' NOT NULL);
INSERT INTO "form_requests" ("id","project","email","name","news_opt_in","notice_version","status") VALUES('f1','trasformazioni-in-movimento','giulia@example.com','Giulia',1,'2026-12-28','pending');
`;

test("prepared migration keeps only real rows, reorders foreign keys and adds form_requests", () => {
  const { sql, counts } = prepareDataMigration({ iamSql: iamDump, formsSql: formsDump });
  assert.equal(counts.members, 1);
  assert.equal(counts.user, 1);
  assert.equal(counts.member_cards, 1);
  assert.equal(counts.form_requests, 1);
  assert.equal(counts.editions, 0);
  assert.ok(!sql.includes("d1_migrations"));
  assert.ok(!sql.includes("sqlite_sequence"));
  assert.ok(!sql.includes("CREATE TABLE"));
  assert.ok(sql.indexOf("INSERT INTO \"user\"") < sql.indexOf("INSERT INTO \"member_cards\""));
  assert.ok(sql.indexOf("INSERT INTO \"members\"") < sql.indexOf("INSERT INTO \"member_cards\""));
  assert.match(sql, /UPDATE form_requests SET last_enqueued_at = NULL/);
  const verified = verifyPreparedSql(sql, counts, migrationsDir);
  assert.equal(verified.member_cards, 1);
  assert.equal(verified.form_requests, 1);
});

test("snapshot preparation refuses unknown tables or form rows in the management snapshot", () => {
  const schema = 'CREATE TABLE "members" ("id" text);\nCREATE TABLE "form_requests" ("id" text);\n';
  assert.throws(
    () =>
      prepareDataMigration({
        iamSql: `${schema}INSERT INTO "surprise" ("id") VALUES(1);`,
        formsSql: formsDump,
      }),
    /unexpected table/,
  );
  assert.throws(
    () =>
      prepareDataMigration({
        iamSql: `${schema}INSERT INTO "form_requests" ("id") VALUES(1);`,
        formsSql: formsDump,
      }),
    /unexpectedly contains form_requests/,
  );
  assert.throws(
    () =>
      prepareDataMigration({
        iamSql: `${schema}UPDATE "members" SET "name" = 'x';`,
        formsSql: formsDump,
      }),
    /unexpected SQL statement/,
  );
  assert.throws(
    () => prepareDataMigration({ iamSql: "", formsSql: formsDump }),
    /iam snapshot does not contain/,
  );
  assert.throws(
    () => prepareDataMigration({ iamSql: iamDump, formsSql: iamDump }),
    /forms snapshot does not contain/,
  );
});

test("local verification catches row count mismatches", () => {
  const { sql, counts } = prepareDataMigration({ iamSql: iamDump, formsSql: formsDump });
  assert.throws(
    () => verifyPreparedSql(sql, { ...counts, members: 2 }, migrationsDir),
    /Local verification failed for members/,
  );
});
