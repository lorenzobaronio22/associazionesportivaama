import type { AppDb } from "../db";
import { auditLog } from "../db/schema";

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
