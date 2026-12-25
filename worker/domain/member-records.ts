import { asc, desc, eq, sql } from "drizzle-orm";
import type { AppDb } from "../db";
import { memberCards, members } from "../db/schema";
import { orNotFound } from "./errors";
import {
  ARCHIVED_MEMBER,
  MEMBER_NOT_FOUND,
  MemberError,
  isoDateTime,
  missingFieldsOf,
  renewalOf,
  type MemberCard,
} from "./member-rules";
import type { Member } from "./wire";

/**
 * The member as every transport reads it: the register row, its cards and the
 * values derived from them. Nothing here writes, so both write paths (the
 * member's own attributes and its cards) can share one reader.
 */
export type { Member };

function toCard(row: typeof memberCards.$inferSelect): MemberCard {
  return {
    id: row.id,
    type: row.type,
    tier: row.tier,
    cardNumber: row.cardNumber,
    issuedOn: row.issuedOn,
    expiresOn: row.expiresOn,
    amountCents: row.amountCents,
    feeCents: row.feeCents,
    createdAt: isoDateTime(row.createdAt),
    updatedAt: isoDateTime(row.updatedAt),
  };
}

export function toMember(row: typeof members.$inferSelect, cards: MemberCard[]): Member {
  return {
    id: row.id,
    name: row.name,
    birthDate: row.birthDate,
    birthPlace: row.birthPlace,
    birthProvince: row.birthProvince,
    birthCountry: row.birthCountry,
    email: row.email,
    phone: row.phone,
    codiceFiscale: row.codiceFiscale,
    ruolo: row.ruolo,
    status: row.status,
    whatsappGroup: row.whatsappGroup,
    welcomeEmailSentAt: row.welcomeEmailSentAt,
    joinedAt: row.joinedAt,
    notes: row.notes,
    deletedAt: row.deletedAt ? isoDateTime(row.deletedAt) : null,
    cards,
    // The API's renewalState is always the AMA card: the SPA recomputes it for
    // whichever card type the list is currently showing.
    ...renewalOf(cards, "ama"),
    missingFields: missingFieldsOf(row),
    createdAt: isoDateTime(row.createdAt),
    updatedAt: isoDateTime(row.updatedAt),
  };
}

export async function readMember(db: AppDb, id: string): Promise<Member | null> {
  const [row] = await db.select().from(members).where(eq(members.id, id)).limit(1);
  if (!row) return null;

  // One card order for every read, so the detail and the list cannot disagree.
  const cardsByMember = await loadCards(db, [id]);
  return toMember(row, cardsByMember.get(id) ?? []);
}

/** A member that vanished mid-request is a 404, never a 500. */
export function readMemberOrThrow(db: AppDb, id: string): Promise<Member> {
  return orNotFound(readMember(db, id), MEMBER_NOT_FOUND);
}

/**
 * The member a write targets: an archived record is refused here rather than
 * amended, so every write path gives the same answer.
 */
export async function readWritableMember(db: AppDb, id: string): Promise<Member> {
  const member = await readMemberOrThrow(db, id);
  if (member.deletedAt) throw new MemberError(ARCHIVED_MEMBER);
  return member;
}

export async function loadCards(
  db: AppDb,
  memberIds: string[],
): Promise<Map<string, MemberCard[]>> {
  const byMember = new Map<string, MemberCard[]>();
  if (memberIds.length === 0) return byMember;

  // One JSON parameter instead of one per id: D1 caps a statement at 100 bound
  // parameters, so a literal id list breaks once the register passes 100 rows.
  const rows = await db
    .select()
    .from(memberCards)
    .where(sql`${memberCards.memberId} in (select value from json_each(${JSON.stringify(memberIds)}))`)
    .orderBy(asc(memberCards.type), desc(memberCards.expiresOn));

  for (const row of rows) {
    const cards = byMember.get(row.memberId) ?? [];
    cards.push(toCard(row));
    byMember.set(row.memberId, cards);
  }
  return byMember;
}
