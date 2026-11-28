import { sqliteTable, text, integer, index } from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";

/**
 * Association members. Intentionally minimal: a name, nothing else yet.
 */
export const members = sqliteTable("members", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .default(sql`(unixepoch() * 1000)`),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .default(sql`(unixepoch() * 1000)`),
});

/**
 * Append-only trail of every mutation, whether it came from the web UI or from
 * an AI assistant through MCP. This is what makes assistant-driven edits
 * auditable.
 */
export const auditLog = sqliteTable(
  "audit_log",
  {
    id: text("id").primaryKey(),
    actorId: text("actor_id"),
    actorLabel: text("actor_label").notNull(),
    source: text("source", { enum: ["web", "mcp"] }).notNull(),
    action: text("action").notNull(),
    memberId: text("member_id"),
    detail: text("detail"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (table) => [index("audit_log_created_at_idx").on(table.createdAt)],
);
