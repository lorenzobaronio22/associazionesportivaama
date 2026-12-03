/**
 * Pure rules for card numerators: the counter that gives a card type its
 * progressive number.
 *
 * Nothing here touches the database, the request or the environment, so the
 * rules are unit-testable in plain node. The Italian messages live here because
 * the SPA and the assistant show them verbatim.
 */
import { DomainError } from "./errors";
import { CARD_TYPE_LABELS, type CardType } from "./member-fields";
import { normalizeCardType } from "./member-rules";

/** A rule about the counter itself, not about a field of it. */
export class NumeratorError extends DomainError {}

export const NUMERATOR_NOT_FOUND = "Numeratore non trovato.";
export const NUMERATOR_TYPE_TAKEN =
  "Esiste già un numeratore attivo per questo tipo di tessera: archivialo prima di crearne uno nuovo.";
export const NUMERATOR_ARCHIVED =
  "Il numeratore è archiviato: ripristinalo prima di modificarne il valore.";
export const NUMERATOR_NOT_ARCHIVED = "Il numeratore non è archiviato.";
export const NUMERATOR_RESTORE_CONFLICT =
  "Esiste già un numeratore attivo per questo tipo di tessera: archivialo prima di ripristinare questo.";

/** Card numbers are text, but a counter is a positive integer. */
export const NUMERATOR_VALUE_MIN = 1;
export const NUMERATOR_VALUE_MAX = 9_999_999;

/**
 * What a caller may send. `type` is the numerator's unique name: it is one of
 * the card types, and only one active numerator exists per type.
 */
export interface NumeratorInput {
  type?: string | null;
  value?: number | string | null;
}

export function normalizeNumeratorType(value: string | null | undefined): CardType {
  return normalizeCardType(value);
}

/**
 * The value is the number the *next* card will get. Accepts what a form sends
 * (a string) and what the API sends (a number); anything that is not a whole
 * number stays out, because a counter with 12,5 has no meaning.
 */
export function normalizeNumeratorValue(value: number | string | null | undefined): number {
  if (value === null || value === undefined || value === "") {
    throw new NumeratorError("Indica il valore del numeratore.");
  }

  const parsed = typeof value === "number" ? value : Number(String(value).trim().replace(",", "."));
  if (!Number.isFinite(parsed)) {
    throw new NumeratorError("Il valore del numeratore deve essere un numero intero.");
  }
  if (!Number.isInteger(parsed)) {
    throw new NumeratorError("Il valore del numeratore deve essere un numero intero.");
  }
  if (parsed < NUMERATOR_VALUE_MIN) {
    throw new NumeratorError(`Il valore del numeratore deve essere almeno ${NUMERATOR_VALUE_MIN}.`);
  }
  if (parsed > NUMERATOR_VALUE_MAX) {
    throw new NumeratorError(`Il valore del numeratore non può superare ${NUMERATOR_VALUE_MAX}.`);
  }
  return parsed;
}

export interface CardNumberPlan {
  /** What the card row will carry, null when nobody supplied or assigned one. */
  cardNumber: string | null;
  /**
   * True when the number comes from the numerator, so the card insert and the
   * counter increment must happen together: that is what keeps the series free
   * of holes.
   */
  consume: boolean;
}

/**
 * Decides what number a new card gets.
 *
 * - No active numerator: the caller's number is used as-is, nothing to consume.
 * - No number supplied: the numerator assigns the next one.
 * - The supplied number is exactly the next one (the form's quick button, or an
 *   assistant quoting card_number_next): the numerator assigns it and advances.
 * - Any other number (a physical card typed by hand): it is kept and the
 *   numerator stays where it is, so pre-existing numbers do not eat the series.
 */
export function planCardNumber(supplied: string | null, nextValue: number | null): CardNumberPlan {
  if (nextValue === null) return { cardNumber: supplied, consume: false };
  const next = String(nextValue);
  if (supplied === null) return { cardNumber: next, consume: true };
  return { cardNumber: supplied, consume: supplied === next };
}

export function numeratorLabel(type: CardType): string {
  return CARD_TYPE_LABELS[type];
}

export function assertTypeFreeOfNumerator(activeExists: boolean): void {
  if (activeExists) throw new NumeratorError(NUMERATOR_TYPE_TAKEN);
}

/** An archived numerator is read-only until it is restored, as for editions. */
export function assertNumeratorEditable(deletedAt: string | null): void {
  if (deletedAt) throw new NumeratorError(NUMERATOR_ARCHIVED);
}

export function assertNumeratorArchived(deletedAt: string | null): void {
  if (!deletedAt) throw new NumeratorError(NUMERATOR_NOT_ARCHIVED);
}

/**
 * Restoring must not give a card type two active numerators: the other one has
 * to be archived first.
 */
export function assertNumeratorRestorable(activeNumeratorId: string | null, id: string): void {
  if (activeNumeratorId && activeNumeratorId !== id) {
    throw new NumeratorError(NUMERATOR_RESTORE_CONFLICT);
  }
}
