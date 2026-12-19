import { desc } from "drizzle-orm";
import type { AppDb } from "../db";
import { auditLog } from "../db/schema";
import { isoDateTime } from "./member-rules";
import type { Activity } from "./wire";

/** Who made a change: the signed-in person or the assistant acting for them. */
export interface Actor {
  id: string | null;
  label: string;
  source: "web" | "mcp";
}

/**
 * Appends one row to the audit trail. Every mutation of every aggregate goes
 * through here, so a change made by an assistant is as traceable as one made in
 * the browser.
 */
export async function recordAudit(
  db: AppDb,
  actor: Actor,
  action: string,
  entityId: string | null,
  detail: string,
): Promise<void> {
  await db.insert(auditLog).values({
    id: crypto.randomUUID(),
    actorId: actor.id,
    actorLabel: actor.label,
    source: actor.source,
    action,
    memberId: entityId,
    detail,
  });
}

/**
 * The trail, newest first: the activity feed the SPA shows. It reads the same
 * table `recordAudit` writes, so it belongs here and not to any one aggregate.
 */
export async function recentActivity(db: AppDb, limit = 50): Promise<Activity[]> {
  const rows = await db.select().from(auditLog).orderBy(desc(auditLog.createdAt)).limit(limit);
  return rows.map((row) => ({
    id: row.id,
    actorLabel: row.actorLabel,
    source: row.source,
    action: row.action,
    detail: row.detail,
    createdAt: isoDateTime(row.createdAt),
  }));
}
