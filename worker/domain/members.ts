import { desc, eq, like } from "drizzle-orm";
import type { AppDb } from "../db";
import { auditLog, members } from "../db/schema";

export interface Member {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
}

export interface Actor {
  id: string | null;
  label: string;
  source: "web" | "mcp";
}

export class MemberError extends Error {}

const NAME_MAX = 80;

function normalizeName(input: string): string {
  const name = input.replace(/\s+/g, " ").trim();
  if (name.length === 0) throw new MemberError("Il nome non può essere vuoto.");
  if (name.length > NAME_MAX) throw new MemberError(`Il nome non può superare ${NAME_MAX} caratteri.`);
  return name;
}

function toMember(row: typeof members.$inferSelect): Member {
  return {
    id: row.id,
    name: row.name,
    createdAt: new Date(row.createdAt).toISOString(),
    updatedAt: new Date(row.updatedAt).toISOString(),
  };
}

async function record(db: AppDb, actor: Actor, action: string, memberId: string | null, detail: string) {
  await db.insert(auditLog).values({
    id: crypto.randomUUID(),
    actorId: actor.id,
    actorLabel: actor.label,
    source: actor.source,
    action,
    memberId,
    detail,
  });
}

/**
 * The single write path for members. Both the REST API (web UI) and the MCP
 * tools go through these functions, so validation, timestamps and auditing
 * cannot drift between the two front doors.
 */
export function memberStore(db: AppDb) {
  return {
    async list(query?: string): Promise<Member[]> {
      const term = query?.trim();
      const rows = term
        ? await db.select().from(members).where(like(members.name, `%${term}%`)).orderBy(members.name)
        : await db.select().from(members).orderBy(members.name);
      return rows.map(toMember);
    },

    async get(id: string): Promise<Member | null> {
      const [row] = await db.select().from(members).where(eq(members.id, id)).limit(1);
      return row ? toMember(row) : null;
    },

    async create(rawName: string, actor: Actor): Promise<Member> {
      const name = normalizeName(rawName);
      const now = new Date();
      const row: typeof members.$inferInsert = {
        id: crypto.randomUUID(),
        name,
        createdAt: now,
        updatedAt: now,
      };
      await db.insert(members).values(row);
      await record(db, actor, "members.create", row.id, name);
      return toMember({ ...row, createdAt: now, updatedAt: now });
    },

    async rename(id: string, rawName: string, actor: Actor): Promise<Member> {
      const name = normalizeName(rawName);
      const existing = await this.get(id);
      if (!existing) throw new MemberError("Associato non trovato.");

      const updatedAt = new Date();
      await db.update(members).set({ name, updatedAt }).where(eq(members.id, id));
      await record(db, actor, "members.update", id, `${existing.name} → ${name}`);
      return { ...existing, name, updatedAt: updatedAt.toISOString() };
    },

    async remove(id: string, actor: Actor): Promise<Member> {
      const existing = await this.get(id);
      if (!existing) throw new MemberError("Associato non trovato.");

      await db.delete(members).where(eq(members.id, id));
      await record(db, actor, "members.delete", id, existing.name);
      return existing;
    },

    async recentActivity(limit = 50) {
      const rows = await db.select().from(auditLog).orderBy(desc(auditLog.createdAt)).limit(limit);
      return rows.map((row) => ({
        id: row.id,
        actorLabel: row.actorLabel,
        source: row.source,
        action: row.action,
        detail: row.detail,
        createdAt: new Date(row.createdAt).toISOString(),
      }));
    },
  };
}

export type MemberStore = ReturnType<typeof memberStore>;
