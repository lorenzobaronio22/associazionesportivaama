import { asc, desc, eq, sql } from "drizzle-orm";
import type { AppDb } from "../db";
import { memberCards, members } from "../db/schema";
import { orNotFound } from "./errors";
import type { CompletionField, MemberStatus, RenewalState, Ruolo } from "./member-fields";
import { MEMBER_NOT_FOUND, missingFieldsOf, renewalOf, type MemberCard } from "./member-rules";

/**
 * The member as every transport reads it: the register row, its cards and the
 * values derived from them. Nothing here writes, so both write paths (the
 * member's own attributes and its cards) can share one reader.
 */
export interface Member {
  id: string;
  name: string;
  birthDate: string | null;
  birthPlace: string | null;
  birthProvince: string | null;
  birthCountry: string | null;
  email: string | null;
  phone: string | null;
  codiceFiscale: string | null;
  ruolo: Ruolo;
  status: MemberStatus;
  whatsappGroup: boolean;
  welcomeEmailSentAt: string | null;
  joinedAt: string | null;
  notes: string | null;
  /** Set when the member is archived (soft delete); the record is never removed. */
  deletedAt: string | null;
  /** Full card history, newest renewal first per type. */
  cards: MemberCard[];
  /** AMA card state, derived and never stored. */
  renewalState: RenewalState;
  /** Latest AMA card expiry, null when the member has no AMA card. */
  validUntil: string | null;
  /** Attributes still missing, so the UI (and the assistant) can nudge. */
  missingFields: CompletionField[];
  createdAt: string;
  updatedAt: string;
}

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
    createdAt: new Date(row.createdAt).toISOString(),
    updatedAt: new Date(row.updatedAt).toISOString(),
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
    deletedAt: row.deletedAt ? new Date(row.deletedAt).toISOString() : null,
    cards,
    // The API's renewalState is always the AMA card: the SPA recomputes it for
    // whichever card type the list is currently showing.
    ...renewalOf(cards, "ama"),
    missingFields: missingFieldsOf(row),
    createdAt: new Date(row.createdAt).toISOString(),
    updatedAt: new Date(row.updatedAt).toISOString(),
  };
}

export async function readMember(db: AppDb, id: string): Promise<Member | null> {
  const [row] = await db.select().from(members).where(eq(members.id, id)).limit(1);
  if (!row) return null;

  const cardRows = await db
    .select()
    .from(memberCards)
    .where(eq(memberCards.memberId, id))
    .orderBy(asc(memberCards.type), desc(memberCards.expiresOn));
  return toMember(row, cardRows.map(toCard));
}

/** A member that vanished mid-request is a 404, never a 500. */
export function readMemberOrThrow(db: AppDb, id: string): Promise<Member> {
  return orNotFound(readMember(db, id), MEMBER_NOT_FOUND);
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
