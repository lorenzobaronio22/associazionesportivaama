import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { acquireLocalDataLock, checkSnapshot, clearLocalAuth, loadDump, readSnapshot, restoreSnapshot, validateDatabase } from "./local-data.mjs";

const schema = `
CREATE TABLE user(id TEXT PRIMARY KEY);
CREATE TABLE members(id TEXT PRIMARY KEY);
CREATE TABLE d1_migrations(id INTEGER PRIMARY KEY, name TEXT);
CREATE TABLE account(user_id TEXT REFERENCES user(id), password TEXT, access_token TEXT, refresh_token TEXT, id_token TEXT);
CREATE TABLE session(id TEXT);
CREATE TABLE jwks(id TEXT);
CREATE TABLE verification(id TEXT);
CREATE TABLE oauth_client(id TEXT);
CREATE TABLE form_requests(id TEXT, status TEXT);
INSERT INTO user VALUES ('user-1');
INSERT INTO members VALUES ('member-1');
INSERT INTO account VALUES ('user-1','password-hash','live-token','refresh','id-token');
INSERT INTO session VALUES ('session-1');
INSERT INTO jwks VALUES ('encrypted-production-key');
INSERT INTO verification VALUES ('reset-token');
INSERT INTO oauth_client VALUES ('production-client');
INSERT INTO form_requests VALUES ('form-1','pending');`;

test("local API and restores are mutually exclusive without stealing locks", () => {
  const directory = mkdtempSync(resolve(tmpdir(), "ama-local-lock-"));
  try {
    const release = acquireLocalDataLock(directory);
    assert.throws(() => acquireLocalDataLock(directory), /lock exists/);
    release();
    const next = acquireLocalDataLock(directory);
    release();
    assert.throws(() => acquireLocalDataLock(directory), /lock exists/);
    next();
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test("snapshot validation and auth cleanup preserve business data and local password login", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(schema);
    assert.equal(validateDatabase(db).members, 1);
    clearLocalAuth(db);
    for (const table of ["session", "verification", "jwks", "oauth_client"])
      assert.equal(db.prepare(`SELECT count(*) AS n FROM ${table}`).get().n, 0);
    assert.deepEqual({ ...db.prepare("SELECT password,access_token,refresh_token,id_token FROM account").get() },
      { password: "password-hash", access_token: null, refresh_token: null, id_token: null });
    assert.equal(validateDatabase(db).members, 1);
    assert.equal(db.prepare("SELECT status FROM form_requests").get().status, "pending");
  } finally { db.close(); }
});

test("broken or foreign SQL snapshots fail validation before replacing local state", async () => {
  const directory = mkdtempSync(resolve(tmpdir(), "ama-local-data-"));
  try {
    assert.throws(() => loadDump("CREATE TABLE unrelated(id TEXT);", resolve(directory, "foreign.sqlite")), /validation failed/);
    assert.throws(() => loadDump(`${schema} INSERT INTO account(user_id) VALUES ('missing-user');`, resolve(directory, "broken.sqlite")), /validation failed/);
    await assert.rejects(restoreSnapshot("/not-read-without-confirmation.sql", false), /--replace/);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test("manifest verification detects tampering and SQL/SQLite checks leave sources untouched", () => {
  const directory = mkdtempSync(resolve(tmpdir(), "ama-snapshot-"));
  const file = resolve(directory, "ama.sql");
  try {
    writeFileSync(file, schema);
    writeFileSync(resolve(directory, "manifest.json"), JSON.stringify({
      version: 1, database: "ama", sha256: createHash("sha256").update(schema).digest("hex"),
    }));
    assert.equal(checkSnapshot(file).members, 1);
    assert.equal(readSnapshot(file).toString(), schema);
    writeFileSync(file, `${schema}\n-- changed`);
    assert.throws(() => readSnapshot(file), /checksum mismatch/);
    rmSync(resolve(directory, "manifest.json"));
    const db = loadDump(schema, resolve(directory, "ama.sqlite"));
    db.close();
    assert.equal(checkSnapshot(resolve(directory, "ama.sqlite")).members, 1);
    const source = new DatabaseSync(resolve(directory, "ama.sqlite"), { readOnly: true });
    try { assert.equal(validateDatabase(source).session, 1); } finally { source.close(); }
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
