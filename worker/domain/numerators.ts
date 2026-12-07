import { and, asc, eq, isNull } from "drizzle-orm";
import type { AppDb } from "../db";
import { cardNumerators } from "../db/schema";
import { recordAudit, type Actor } from "./audit";
import { NotFoundError } from "./errors";
import { CARD_TYPE_LABELS, type CardType } from "./member-fields";
import { formatChanges, normalizeCardType, type FieldChange } from "./member-rules";
import {
  NUMERATOR_NOT_FOUND,
  assertNumeratorArchived,
  assertNumeratorEditable,
  assertNumeratorRestorable,
  assertTypeFreeOfNumerator,
  normalizeNumeratorValue,
  numeratorLabel,
  type NumeratorInput,
} from "./numerator-rules";

export interface CardNumerator {
  id: string;
  /** The numerator's name: one of the card types. */
  cardType: CardType;
  /** The number the next card of this type will get; card creation advances it. */
  nextValue: number;
  /** Soft delete: an archived numerator can be restored, never resurrected twice. */
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

function toNumerator(row: typeof cardNumerators.$inferSelect): CardNumerator {
  return {
    id: row.id,
    cardType: row.cardType,
    nextValue: row.nextValue,
    deletedAt: row.deletedAt ? new Date(row.deletedAt).toISOString() : null,
    createdAt: new Date(row.createdAt).toISOString(),
    updatedAt: new Date(row.updatedAt).toISOString(),
  };
}

/**
 * The active numerator of one card type, or null. Read by the card write path
 * right before it inserts a card, so numbering and creation agree.
 */
export async function activeNumeratorFor(
  db: AppDb,
  type: CardType,
): Promise<{ id: string; nextValue: number } | null> {
  const [row] = await db
    .select({ id: cardNumerators.id, nextValue: cardNumerators.nextValue })
    .from(cardNumerators)
    .where(and(eq(cardNumerators.cardType, type), isNull(cardNumerators.deletedAt)))
    .limit(1);
  return row ?? null;
}

/**
 * The write path for card numerators: one active counter per card type, whose
 * value is corrected by hand when the register and the printed cards disagree.
 * Archiving is reversible; restoring is refused while another numerator is
 * active for the same type.
 */
export function numeratorStore(db: AppDb) {
  const readNumerator = async (id: string): Promise<CardNumerator | null> => {
    const [row] = await db.select().from(cardNumerators).where(eq(cardNumerators.id, id)).limit(1);
    return row ? toNumerator(row) : null;
  };

  return {
    /** Active numerators, one per card type; archived ones only when asked. */
    async list(options?: { includeDeleted?: boolean }): Promise<CardNumerator[]> {
      const query = db.select().from(cardNumerators);
      const rows = options?.includeDeleted
        ? await query.orderBy(asc(cardNumerators.cardType), asc(cardNumerators.createdAt))
        : await query
            .where(isNull(cardNumerators.deletedAt))
            .orderBy(asc(cardNumerators.cardType), asc(cardNumerators.createdAt));
      return rows.map(toNumerator);
    },

    get: readNumerator,

    /**
     * The next number for a card type, for the form's quick button and the
     * assistant. Reading never advances the counter: only a card creation does.
     */
    async nextNumber(type: CardType): Promise<{
      cardType: CardType;
      nextNumber: number | null;
      numeratorId: string | null;
    }> {
      const active = await activeNumeratorFor(db, type);
      return {
        cardType: type,
        nextNumber: active?.nextValue ?? null,
        numeratorId: active?.id ?? null,
      };
    },

    async create(input: NumeratorInput, actor: Actor): Promise<CardNumerator> {
      const type = normalizeCardType(input.type);
      const nextValue = normalizeNumeratorValue(input.value);

      assertTypeFreeOfNumerator((await activeNumeratorFor(db, type)) !== null);

      const now = new Date();
      const id = crypto.randomUUID();
      await db.insert(cardNumerators).values({ id, cardType: type, nextValue, createdAt: now, updatedAt: now });
      await recordAudit(
        db,
        actor,
        "numerators.create",
        null,
        `Creato: ${numeratorLabel(type)} — prossimo numero ${nextValue}`,
      );

      const created = await readNumerator(id);
      if (!created) throw new NotFoundError(NUMERATOR_NOT_FOUND);
      return created;
    },

    /** Corrects the counter by hand: a human mistake must be fixable. */
    async update(id: string, input: NumeratorInput, actor: Actor): Promise<CardNumerator> {
      const existing = await readNumerator(id);
      if (!existing) throw new NotFoundError(NUMERATOR_NOT_FOUND);
      assertNumeratorEditable(existing.deletedAt);

      if (input.value === undefined) return existing;
      const nextValue = normalizeNumeratorValue(input.value);
      if (nextValue === existing.nextValue) return existing;

      const changes: FieldChange[] = [
        {
          label: "Prossimo numero",
          before: String(existing.nextValue),
          after: String(nextValue),
        },
      ];

      await db
        .update(cardNumerators)
        .set({ nextValue, updatedAt: new Date() })
        .where(eq(cardNumerators.id, id));
      await recordAudit(
        db,
        actor,
        "numerators.update",
        null,
        `${CARD_TYPE_LABELS[existing.cardType]}: ${formatChanges(changes)}`,
      );

      const updated = await readNumerator(id);
      if (!updated) throw new NotFoundError(NUMERATOR_NOT_FOUND);
      return updated;
    },

    /**
     * Soft delete: the card type can then get a new numerator, and this one
     * stays in the audit trail and can be restored if nothing took its place.
     */
    async remove(id: string, actor: Actor): Promise<CardNumerator> {
      const existing = await readNumerator(id);
      if (!existing) throw new NotFoundError(NUMERATOR_NOT_FOUND);
      if (existing.deletedAt) return existing;

      const now = new Date();
      await db
        .update(cardNumerators)
        .set({ deletedAt: now, updatedAt: now })
        .where(eq(cardNumerators.id, id));
      await recordAudit(
        db,
        actor,
        "numerators.delete",
        null,
        `Archiviato: ${numeratorLabel(existing.cardType)} (prossimo numero ${existing.nextValue})`,
      );

      const updated = await readNumerator(id);
      if (!updated) throw new NotFoundError(NUMERATOR_NOT_FOUND);
      return updated;
    },

    async restore(id: string, actor: Actor): Promise<CardNumerator> {
      const existing = await readNumerator(id);
      if (!existing) throw new NotFoundError(NUMERATOR_NOT_FOUND);
      assertNumeratorArchived(existing.deletedAt);
      assertNumeratorRestorable(
        (await activeNumeratorFor(db, existing.cardType))?.id ?? null,
        existing.id,
      );

      await db
        .update(cardNumerators)
        .set({ deletedAt: null, updatedAt: new Date() })
        .where(eq(cardNumerators.id, id));
      await recordAudit(
        db,
        actor,
        "numerators.restore",
        null,
        `Ripristinato: ${numeratorLabel(existing.cardType)} (prossimo numero ${existing.nextValue})`,
      );

      const updated = await readNumerator(id);
      if (!updated) throw new NotFoundError(NUMERATOR_NOT_FOUND);
      return updated;
    },
  };
}

export type NumeratorStore = ReturnType<typeof numeratorStore>;
