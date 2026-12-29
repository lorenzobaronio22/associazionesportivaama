import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vite-plus/test";

const migrations = resolve(dirname(fileURLToPath(import.meta.url)), "../../drizzle/migrations");

function openDatabase(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  const journal = JSON.parse(readFileSync(join(migrations, "meta/_journal.json"), "utf8")) as {
    entries: { tag: string }[];
  };
  for (const { tag } of journal.entries) {
    for (const part of readFileSync(join(migrations, `${tag}.sql`), "utf8").split(
      "--> statement-breakpoint",
    )) {
      if (part.trim()) db.exec(part);
    }
  }
  return db;
}

describe("form request table in the shared ama database", () => {
  it("enforces one normalized address per project and the consent check", () => {
    const db = openDatabase();
    try {
      const insert = db.prepare("INSERT INTO form_requests (id, project, email, name, news_opt_in, notice_version) VALUES (?, ?, ?, ?, ?, ?)");
      insert.run("id-1", "trasformazioni-in-movimento", "giulia@example.com", "Giulia", 0, "2026-12-28");
      expect(() => insert.run("id-2", "trasformazioni-in-movimento", "giulia@example.com", "Giulia", 0, "2026-12-28")).toThrow(/UNIQUE constraint failed/);
      insert.run("id-3", "altro-progetto", "giulia@example.com", "Giulia", 0, "2026-12-28");
      expect(db.prepare("SELECT COUNT(*) AS total FROM form_requests").get()).toMatchObject({ total: 2 });
      expect(() => insert.run("id-4", "terzo-progetto", "altro@example.com", "Giulia", 2, "2026-12-28")).toThrow(/CHECK constraint failed/);
      expect(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('members', 'user', 'form_requests')").all()).toHaveLength(3);
      expect(readdirSync(migrations).filter((name) => name.startsWith("0008"))).toHaveLength(1);
    } finally {
      db.close();
    }
  });
});
