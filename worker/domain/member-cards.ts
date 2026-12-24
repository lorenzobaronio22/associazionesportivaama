import { and, eq, isNull, sql } from "drizzle-orm";
import type { AppDb } from "../db";
import { cardNumerators, memberCards } from "../db/schema";
import { recordAudit, type Actor } from "./audit";
import { NotFoundError } from "./errors";
import { CARD_TIER_LABELS, CARD_TYPE_LABELS, type CardType } from "./member-fields";
import {
  ARCHIVED_MEMBER,
  CARD_NOT_FOUND,
  MemberError,
  assertExpiryOrder,
  cardLabel,
  cardStartsOn,
  cardSummary,
  diffRecorder,
  formatChanges,
  formatEuro,
  formatItDate,
  normalizeCardNumber,
  normalizeCardTier,
  normalizeCardType,
  normalizeCents,
  normalizeDate,
  resolveExpiry,
  type FieldChange,
  type MemberCard,
} from "./member-rules";
import { readMemberOrThrow, type Member } from "./member-records";
import { activeNumeratorFor } from "./numerators";
import { planCardNumber } from "./numerator-rules";

export interface CardInput {
  type?: string | null;
  tier?: string | null;
  cardNumber?: string | null;
  issuedOn?: string | null;
  expiresOn?: string | null;
  amountCents?: number | string | null;
  feeCents?: number | string | null;
}

/**
 * One card per type may be valid at a time: a renewal starts after the previous
 * card of the same type expires. History stays, overlapping periods do not.
 */
async function assertCardPeriodFree(
  db: AppDb,
  memberId: string,
  type: CardType,
  issuedOn: string | null,
  expiresOn: string,
  ignoreCardId?: string,
) {
  const rows = await db
    .select()
    .from(memberCards)
    .where(and(eq(memberCards.memberId, memberId), eq(memberCards.type, type)));

  const start = cardStartsOn(issuedOn);
  const overlapping = rows.find(
    (row) =>
      row.id !== ignoreCardId && cardStartsOn(row.issuedOn) <= expiresOn && start <= row.expiresOn,
  );
  if (overlapping) {
    throw new MemberError(
      `Esiste già una ${CARD_TYPE_LABELS[type]} valida in questo periodo (scade il ${formatItDate(overlapping.expiresOn)}). ` +
        "Registra il rinnovo dopo quella scadenza.",
    );
  }
}

/**
 * The card half of the member write path: adding, correcting and removing a
 * card, always through the member it belongs to, so the audit row names the
 * member and an archived record is refused the same way every time.
 */
export function memberCardStore(db: AppDb) {
  /**
   * The member a card write targets. An archived record is refused here rather
   * than amended, so every card method gets the same answer.
   */
  const cardHolder = async (memberId: string): Promise<Member> => {
    const member = await readMemberOrThrow(db, memberId);
    if (member.deletedAt) throw new MemberError(ARCHIVED_MEMBER);
    return member;
  };

  /** The card a write targets, read off the member's own history. */
  const cardOf = (member: Member, cardId: string): MemberCard => {
    const card = member.cards.find((item) => item.id === cardId);
    if (!card) throw new NotFoundError(CARD_NOT_FOUND);
    return card;
  };

  return {
    async addCard(memberId: string, input: CardInput, actor: Actor): Promise<Member> {
      await cardHolder(memberId);

      const type = normalizeCardType(input.type);
      const tier = normalizeCardTier(input.tier, type);
      const cardNumber = normalizeCardNumber(input.cardNumber);
      const issuedOn = normalizeDate(input.issuedOn, "Data di rilascio", { allowFuture: true });
      const expiresOn = resolveExpiry(
        issuedOn,
        normalizeDate(input.expiresOn, "Data di scadenza", { allowFuture: true }),
      );
      assertExpiryOrder(issuedOn, expiresOn);
      const amountCents = normalizeCents(input.amountCents, "Importo");
      const feeCents = normalizeCents(input.feeCents, "Mora");

      await assertCardPeriodFree(db, memberId, type, issuedOn, expiresOn);

      const now = new Date();
      const cardId = crypto.randomUUID();
      const numerator = await activeNumeratorFor(db, type);
      const plan = planCardNumber(cardNumber, numerator?.nextValue ?? null);

      const values = {
        id: cardId,
        memberId,
        type,
        tier,
        issuedOn,
        expiresOn,
        amountCents,
        feeCents,
        createdAt: now,
        updatedAt: now,
      };

      // The number the card actually carries, for the audit line: the insert
      // returns the row it wrote, so this holds even when a concurrent creation
      // moved the counter since it was read above.
      let assignedNumber = plan.cardNumber;
      if (plan.consume) {
        // The insert draws the number inside its own statement and the
        // increment runs in the same batch: one batch is one transaction, so a
        // card that fails to save leaves no hole in the numbering.
        const [inserted] = await db.batch([
          db
            .insert(memberCards)
            .values({
              ...values,
              cardNumber: sql`(select cast(next_value as text) from card_numerators where card_type = ${type} and deleted_at is null)`,
            })
            .returning({ cardNumber: memberCards.cardNumber }),
          db
            .update(cardNumerators)
            .set({ nextValue: sql`${cardNumerators.nextValue} + 1`, updatedAt: now })
            .where(and(eq(cardNumerators.cardType, type), isNull(cardNumerators.deletedAt))),
        ]);
        assignedNumber = inserted[0]?.cardNumber ?? assignedNumber;
      } else {
        await db.insert(memberCards).values({ ...values, cardNumber: assignedNumber });
      }

      await recordAudit(
        db,
        actor,
        "members.cards.create",
        memberId,
        `Aggiunta: ${cardSummary(type, tier, assignedNumber, expiresOn)}`,
      );

      return readMemberOrThrow(db, memberId);
    },

    async updateCard(memberId: string, cardId: string, input: CardInput, actor: Actor): Promise<Member> {
      const member = await cardHolder(memberId);
      const card = cardOf(member, cardId);

      const type = input.type === undefined || input.type === null ? card.type : normalizeCardType(input.type);
      const tier = normalizeCardTier(input.tier === undefined ? card.tier : input.tier, type);
      const cardNumber =
        input.cardNumber === undefined ? card.cardNumber : normalizeCardNumber(input.cardNumber);
      const issuedOn =
        input.issuedOn === undefined
          ? card.issuedOn
          : normalizeDate(input.issuedOn, "Data di rilascio", { allowFuture: true });
      const expiresOn = resolveExpiry(
        issuedOn,
        input.expiresOn === undefined
          ? card.expiresOn
          : normalizeDate(input.expiresOn, "Data di scadenza", { allowFuture: true }),
      );
      assertExpiryOrder(issuedOn, expiresOn);
      const amountCents =
        input.amountCents === undefined ? card.amountCents : normalizeCents(input.amountCents, "Importo");
      const feeCents = input.feeCents === undefined ? card.feeCents : normalizeCents(input.feeCents, "Mora");

      await assertCardPeriodFree(db, memberId, type, issuedOn, expiresOn, card.id);

      const changes: FieldChange[] = [];
      const diff = diffRecorder(changes);
      diff("Tipo", CARD_TYPE_LABELS[card.type], CARD_TYPE_LABELS[type]);
      diff(
        "Livello",
        card.tier ? CARD_TIER_LABELS[card.tier] : null,
        tier ? CARD_TIER_LABELS[tier] : null,
      );
      diff("Numero tessera", card.cardNumber, cardNumber);
      diff("Rilascio", card.issuedOn, issuedOn);
      diff("Scadenza", card.expiresOn, expiresOn);
      diff("Importo", formatEuro(card.amountCents), formatEuro(amountCents));
      diff("Mora", formatEuro(card.feeCents), formatEuro(feeCents));

      if (changes.length === 0) return member;

      await db
        .update(memberCards)
        .set({ type, tier, cardNumber, issuedOn, expiresOn, amountCents, feeCents, updatedAt: new Date() })
        .where(eq(memberCards.id, card.id));
      await recordAudit(
        db,
        actor,
        "members.cards.update",
        memberId,
        `${cardLabel(type, tier)}: ${formatChanges(changes)}`,
      );

      return readMemberOrThrow(db, memberId);
    },

    /** Removing a card fixes a data-entry mistake; the audit log keeps the detail. */
    async removeCard(memberId: string, cardId: string, actor: Actor): Promise<Member> {
      const member = await cardHolder(memberId);
      const card = cardOf(member, cardId);

      await db.delete(memberCards).where(eq(memberCards.id, card.id));
      await recordAudit(
        db,
        actor,
        "members.cards.delete",
        memberId,
        `Rimossa: ${cardSummary(card.type, card.tier, card.cardNumber, card.expiresOn)}`,
      );

      return readMemberOrThrow(db, memberId);
    },
  };
}

export type MemberCardStore = ReturnType<typeof memberCardStore>;
