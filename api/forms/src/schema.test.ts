import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vite-plus/test";

const migration = resolve(dirname(fileURLToPath(import.meta.url)), "../migrations/0001_requests.sql");

describe("form request D1 migration", () => {
  it("rebuilds the table and enforces one normalized address per project", () => {
    const db = new DatabaseSync(":memory:");
    try {
      db.exec(readFileSync(migration, "utf8"));
      const insert = db.prepare("INSERT INTO form_requests (id, project, email, name, news_opt_in, notice_version) VALUES (?, ?, ?, ?, ?, ?)");
      insert.run("id-1", "trasformazioni-in-movimento", "giulia@example.com", "Giulia", 0, "2026-12-28");
      expect(() => insert.run("id-2", "trasformazioni-in-movimento", "giulia@example.com", "Giulia", 0, "2026-12-28")).toThrow(/UNIQUE constraint failed/);
      insert.run("id-3", "altro-progetto", "giulia@example.com", "Giulia", 0, "2026-12-28");
      expect(db.prepare("SELECT COUNT(*) AS total FROM form_requests").get()).toMatchObject({ total: 2 });
      expect(() => insert.run("id-4", "terzo-progetto", "altro@example.com", "Giulia", 2, "2026-12-28")).toThrow(/CHECK constraint failed/);
    } finally {
      db.close();
    }
  });
});
