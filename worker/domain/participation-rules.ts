/**
 * Pure participation rules, including the derived VAT regime.
 *
 * The regime is computed from what the register can prove — an active member
 * with a card valid on the edition date — and never guessed: when the proof is
 * missing the regime stays `null` and a person decides, with a note. The result
 * is frozen on the participation so correcting an old card cannot rewrite a
 * past registration's tax treatment.
 */
import {
  CONTRIBUTION_KINDS,
  VAT_REGIMES,
  type ContributionKind,
  type VatRegime,
} from "./catalog-fields";
import { hasField } from "./catalog-rules";
import { DomainError } from "./errors";
import type { CardTier, CardType, MemberStatus } from "./member-fields";
import { cardLabel, formatItDate, normalizeCents, normalizeNotes, normalizeText } from "./member-rules";

export class ParticipationError extends DomainError {}

export const VAT_NOTE_MAX = 200;

/** The subset of a card the VAT rule needs: identity and validity period. */
export interface CardEvidence {
  type: CardType;
  tier: CardTier | null;
  cardNumber: string | null;
  issuedOn: string | null;
  expiresOn: string;
}

/**
 * What the register knows about membership on a date. Status and archive flag
 * are the current values: the register does not keep a status history, so the
 * basis text says "al <data>" but the check is "as of today, active since".
 */
export interface MembershipOn {
  status: MemberStatus;
  joinedAt: string | null;
  deletedAt: string | null;
}

export interface VatInput {
  contributionKind: ContributionKind;
  member: MembershipOn;
  cards: CardEvidence[];
  /** The edition's start date: a multi-day retreat is pinned to its first day. */
  editionDate: string;
}

export interface ParticipationInput {
  /** Create only: who is being registered to the edition. */
  memberId?: string | null;
  contributionKind?: string | null;
  amountCents?: number | string | null;
  notes?: string | null;
  cancelled?: boolean | null;
}

export interface VatDecisionInput {
  vatRegime?: string | null;
  vatNote?: string | null;
}

/** A card with no issue date counts as valid from the beginning, as in cards. */
export function isCardValidOn(
  card: Pick<CardEvidence, "issuedOn" | "expiresOn">,
  date: string,
): boolean {
  const start = card.issuedOn ?? "0000-01-01";
  return start <= date && date <= card.expiresOn;
}

/** The card to quote as evidence: the one expiring last among those valid. */
export function validCardOn(cards: CardEvidence[], date: string): CardEvidence | null {
  let found: CardEvidence | null = null;
  for (const card of cards) {
    if (!isCardValidOn(card, date)) continue;
    if (!found || card.expiresOn > found.expiresOn) found = card;
  }
  return found;
}

export function isMemberActiveOn(member: MembershipOn, date: string): boolean {
  if (member.deletedAt !== null) return false;
  if (member.status !== "active") return false;
  return member.joinedAt === null || member.joinedAt <= date;
}

/** "Tessera AMA Gold n. 123", the way the audit log and the UI quote a card. */
export function cardEvidenceLabel(card: CardEvidence): string {
  const label = cardLabel(card.type, card.tier);
  return card.cardNumber ? `${label} n. ${card.cardNumber}` : label;
}

/**
 * The one outcome the register can prove is `not_subject`; everything else is
 * left to a human. `free` carries no regime at all, `donation` is outside the
 * scope by nature.
 */
export function deriveVatRegime(input: VatInput): { vatRegime: VatRegime | null; vatBasis: string } {
  if (input.contributionKind === "free") {
    return { vatRegime: null, vatBasis: "Gratuito: nessun corrispettivo." };
  }
  if (input.contributionKind === "donation") {
    return { vatRegime: "not_subject", vatBasis: "Donazione: fuori dal campo di applicazione." };
  }

  const date = formatItDate(input.editionDate);
  const card = validCardOn(input.cards, input.editionDate);
  if (!card) return { vatRegime: null, vatBasis: `Nessuna tessera valida al ${date}.` };
  if (!isMemberActiveOn(input.member, input.editionDate)) {
    return { vatRegime: null, vatBasis: `Associato non attivo al ${date}.` };
  }
  return {
    vatRegime: "not_subject",
    vatBasis: `${cardEvidenceLabel(card)} valida al ${date}.`,
  };
}

export function normalizeContributionKind(
  value: string | null | undefined,
  fallback: ContributionKind,
): ContributionKind {
  const key = value?.trim().toLowerCase();
  if (!key) return fallback;
  if (!CONTRIBUTION_KINDS.includes(key as ContributionKind)) {
    throw new ParticipationError(`Contribuzione non valida: usa ${CONTRIBUTION_KINDS.join(", ")}.`);
  }
  return key as ContributionKind;
}

/** `free` always means zero, and a zero-amount "free" is not a discount. */
export function resolveAmount(
  kind: ContributionKind,
  value: number | string | null | undefined,
): number | null {
  if (kind !== "free") return normalizeCents(value, "Importo");
  const amount = normalizeCents(value, "Importo");
  if (amount !== null && amount !== 0) {
    throw new ParticipationError("Una partecipazione gratuita deve avere importo 0.");
  }
  return 0;
}

export function normalizeVatRegime(value: string | null | undefined): VatRegime {
  const key = value?.trim().toLowerCase();
  if (!key || !VAT_REGIMES.includes(key as VatRegime)) {
    throw new ParticipationError(`Regime IVA non valido: usa ${VAT_REGIMES.join(", ")}.`);
  }
  return key as VatRegime;
}

/** Overriding the derived regime is always a deliberate, documented choice. */
export function overrideVatRegime(
  regime: string | null | undefined,
  note: string | null | undefined,
): { vatRegime: VatRegime; vatBasis: string } {
  const vatRegime = normalizeVatRegime(regime);
  const reason = normalizeText(note, VAT_NOTE_MAX, "Motivo del regime IVA");
  if (!reason) throw new ParticipationError("Indica il motivo della scelta del regime IVA.");
  return { vatRegime, vatBasis: `Forzato: ${reason}` };
}

export function normalizeParticipationNotes(value: string | null | undefined): string | null {
  return normalizeNotes(value);
}

/** True when the caller asked to change something other than the cancel flag. */
export function hasContributionChanges(input: ParticipationInput): boolean {
  return (
    hasField(input, "contributionKind") ||
    hasField(input, "amountCents") ||
    hasField(input, "notes")
  );
}
