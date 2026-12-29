/**
 * Pure member rules: input validation, formatting and the derived renewal
 * state.
 *
 * Nothing here touches the database, the request or the environment. That is
 * what makes the domain unit-testable in plain node (member-rules.test.ts) and
 * keeps every Italian message — the text the SPA and MCP clients show verbatim
 * — in one place.
 */
import { DomainError } from "./errors";
import {
  CARD_TIERS,
  CARD_TIER_LABELS,
  CARD_TYPES,
  CARD_TYPE_LABELS,
  COMPLETION_FIELDS,
  EXPIRING_WINDOW_DAYS,
  MEMBER_STATUSES,
  RUOLI,
  type CardTier,
  type CardType,
  type CompletionField,
  type MemberStatus,
  type RenewalState,
  type Ruolo,
} from "./member-fields";

export interface MemberCard {
  id: string;
  type: CardType;
  tier: CardTier | null;
  cardNumber: string | null;
  issuedOn: string | null;
  /** Never null: an unknown expiry is derived from the issue date. */
  expiresOn: string;
  amountCents: number | null;
  feeCents: number | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * Everything a caller may send. On create only `name` is required; on update
 * any subset is accepted, `null` clears an optional value, `undefined` leaves
 * it untouched.
 */
export interface MemberInput {
  name?: string | null;
  birthDate?: string | null;
  birthPlace?: string | null;
  birthProvince?: string | null;
  birthCountry?: string | null;
  email?: string | null;
  phone?: string | null;
  codiceFiscale?: string | null;
  // Kept as plain strings here: the normalizers below are the only validator,
  // so REST, MCP and the UI all get the same Italian error messages.
  ruolo?: string | null;
  status?: string | null;
  whatsappGroup?: boolean | null;
  welcomeEmailSentAt?: string | null;
  joinedAt?: string | null;
  notes?: string | null;
}

export class MemberError extends DomainError {}

/** The message a failure shows when it carries none of its own. */
export const GENERIC_ERROR = "Si è verificato un errore. Riprova.";

export const MEMBER_NOT_FOUND = "Associato non trovato.";
export const CARD_NOT_FOUND = "Tessera non trovata.";

export const ARCHIVED_MEMBER = "L'associato è archiviato: ripristinalo prima di modificare le tessere.";

export const NAME_MAX = 80;
export const EMAIL_MAX = 160;
export const PHONE_MAX = 32;
export const NOTES_MAX = 500;
export const CARD_NUMBER_MAX = 40;
export const PLACE_MAX = 80;
export const COUNTRY_MAX = 40;
export const FISCAL_CODE_LENGTH = 16;
/** A card without an explicit expiry lives this long from its issue date. */
export const CARD_LIFETIME_YEARS = 365;
/** 100.000 €, generous and keeps a typo from becoming a nine-digit amount. */
export const MAX_CENTS = 10_000_000;

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const ITALIAN_DATE = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_PATTERN = /^[+()\d][\d\s().\-/]*$/;
const FISCAL_CODE_PATTERN = /^[A-Z0-9]{16}$/;
const PROVINCE_PATTERN = /^[A-Z]{2}$/;

export function normalizeName(input: string): string {
  const name = input.replace(/\s+/g, " ").trim();
  if (name.length === 0) throw new MemberError("Il nome non può essere vuoto.");
  if (name.length > NAME_MAX) throw new MemberError(`Il nome non può superare ${NAME_MAX} caratteri.`);
  return name;
}

/** Trims and collapses whitespace; an empty string means "no value". */
export function normalizeText(value: string | null | undefined, max: number, label: string): string | null {
  if (value === null || value === undefined) return null;
  const text = value.replace(/\s+/g, " ").trim();
  if (text.length === 0) return null;
  if (text.length > max) throw new MemberError(`${label}: massimo ${max} caratteri.`);
  return text;
}

export function normalizeNotes(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const text = value
    .replace(/\r\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (text.length === 0) return null;
  if (text.length > NOTES_MAX) throw new MemberError(`Note: massimo ${NOTES_MAX} caratteri.`);
  return text;
}

export function normalizeEmail(value: string | null | undefined): string | null {
  const email = normalizeText(value, EMAIL_MAX, "Email")?.toLowerCase() ?? null;
  if (email && !EMAIL_PATTERN.test(email)) {
    throw new MemberError("Email non valida.");
  }
  return email;
}

export function normalizePhone(value: string | null | undefined): string | null {
  const phone = normalizeText(value, PHONE_MAX, "Telefono");
  if (phone && !PHONE_PATTERN.test(phone)) {
    throw new MemberError("Telefono non valido: usa cifre, spazi e i simboli + - / ( ).");
  }
  return phone;
}

export function normalizeCodiceFiscale(value: string | null | undefined): string | null {
  const raw = normalizeText(value, FISCAL_CODE_LENGTH + 8, "Codice fiscale");
  const codiceFiscale = raw?.replace(/\s+/g, "").toUpperCase() ?? null;
  if (codiceFiscale && !FISCAL_CODE_PATTERN.test(codiceFiscale)) {
    throw new MemberError(`Il codice fiscale deve avere ${FISCAL_CODE_LENGTH} caratteri alfanumerici.`);
  }
  return codiceFiscale;
}

export function normalizeProvince(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const province = value.replace(/\s+/g, " ").trim().toUpperCase();
  if (province.length === 0) return null;
  // The pattern is the single check, so "Varese" gets the two-letter hint
  // rather than a length complaint about a length it never agreed to.
  if (!PROVINCE_PATTERN.test(province)) {
    throw new MemberError("Provincia: usa la sigla di due lettere, per esempio VA.");
  }
  return province;
}

/**
 * Accepts `gg/mm/aaaa` (what people type) and `aaaa-mm-gg` (what the web form
 * sends), returns the ISO form used in the database. Rejects impossible dates,
 * and future dates unless the field allows them (card expiries do).
 */
export function normalizeDate(
  value: string | null | undefined,
  label: string,
  options?: { allowFuture?: boolean },
): string | null {
  if (value === null || value === undefined) return null;
  const text = value.trim();
  if (text.length === 0) return null;

  let iso: string | null = null;
  const italian = ITALIAN_DATE.exec(text);
  if (ISO_DATE.test(text)) {
    iso = text;
  } else if (italian) {
    iso = `${italian[3]}-${italian[2].padStart(2, "0")}-${italian[1].padStart(2, "0")}`;
  }
  if (!iso) throw new MemberError(`${label}: usa il formato gg/mm/aaaa.`);

  const [year, month, day] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    throw new MemberError(`${label}: la data non esiste.`);
  }
  if (year < 1900) {
    throw new MemberError(`${label}: la data deve essere successiva al 1900.`);
  }
  if (!options?.allowFuture && date.getTime() > Date.now()) {
    throw new MemberError(`${label}: la data deve essere passata.`);
  }
  return iso;
}

/**
 * The one lookup for every closed vocabulary: a caller value matches a stored
 * key after trimming and lowercasing, or it does not. The list narrows the
 * result, so no caller needs a cast.
 */
export function choiceOf<T extends string>(
  choices: readonly T[],
  value: string | null | undefined,
): T | null {
  const key = value?.trim().toLowerCase();
  return choices.find((choice) => choice === key) ?? null;
}

export function normalizeRuolo(value: string | null | undefined, fallback: Ruolo): Ruolo {
  if (!value?.trim()) return fallback;
  const ruolo = choiceOf(RUOLI, value);
  if (!ruolo) throw new MemberError(`Ruolo non valido: usa ${RUOLI.join(", ")}.`);
  return ruolo;
}

export function normalizeStatus(value: string | null | undefined, fallback: MemberStatus): MemberStatus {
  if (!value?.trim()) return fallback;
  const status = choiceOf(MEMBER_STATUSES, value);
  if (!status) throw new MemberError(`Stato non valido: usa ${MEMBER_STATUSES.join(", ")}.`);
  return status;
}

export function normalizeBoolean(value: boolean | null | undefined): boolean {
  return value === true;
}

/** Reads a number or a decimal string ("12,50" or "12.50") as a number. */
export function readDecimal(value: number | string): number {
  return typeof value === "number" ? value : Number(String(value).trim().replace(",", "."));
}

export function normalizeCents(value: number | string | null | undefined, label: string): number | null {
  if (value === null || value === undefined) return null;
  const amount = readDecimal(value);
  if (!Number.isFinite(amount) || amount < 0) {
    throw new MemberError(`${label}: importo non valido.`);
  }
  // Euro cents are integers: rounding "12,50" to 13 would change the amount a
  // caller meant to record without telling anyone.
  if (!Number.isInteger(amount)) {
    throw new MemberError(`${label}: usa i centesimi interi, per esempio 1250 per 12,50 €.`);
  }
  if (amount > MAX_CENTS) throw new MemberError(`${label}: importo troppo alto.`);
  return amount;
}

export function normalizeCardType(value: string | null | undefined): CardType {
  const type = choiceOf(CARD_TYPES, value);
  if (!type) throw new MemberError(`Tipo tessera non valido: usa ${CARD_TYPES.join(", ")}.`);
  return type;
}

export function normalizeCardTier(value: string | null | undefined, type: CardType): CardTier | null {
  const key = typeof value === "string" ? value.trim().toLowerCase() : null;
  if (type !== "ama") {
    if (key) throw new MemberError("Il livello Gold/Silver vale solo per la tessera AMA.");
    return null;
  }
  if (!key) throw new MemberError("Indica il livello della tessera AMA: gold o silver.");
  const tier = choiceOf(CARD_TIERS, key);
  if (!tier) throw new MemberError(`Livello tessera non valido: usa ${CARD_TIERS.join(", ")}.`);
  return tier;
}

export function normalizeCardNumber(value: string | null | undefined): string | null {
  return normalizeText(value, CARD_NUMBER_MAX, "Numero tessera")?.toUpperCase() ?? null;
}

function shiftIsoDate(iso: string, years: number, days: number): string {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(Date.UTC(year + years, month - 1, day + days)).toISOString().slice(0, 10);
}

export function addYears(iso: string, years: number): string {
  return shiftIsoDate(iso, years, 0);
}

export function addDays(iso: string, days: number): string {
  return shiftIsoDate(iso, 0, days);
}

/**
 * A card always has an expiry: given one we keep it, otherwise the issue date
 * plus a very long lifetime stands for "no renewal needed in practice".
 */
export function resolveExpiry(issuedOn: string | null, expiresOn: string | null): string {
  if (expiresOn) return expiresOn;
  if (!issuedOn) throw new MemberError("Indica la data di rilascio o la scadenza della tessera.");
  return addYears(issuedOn, CARD_LIFETIME_YEARS);
}

export function assertExpiryOrder(issuedOn: string | null, expiresOn: string): void {
  if (issuedOn && expiresOn < issuedOn) {
    throw new MemberError("La scadenza della tessera non può precedere la data di rilascio.");
  }
}

/** A card with no issue date counts as valid from the beginning. */
export function cardStartsOn(issuedOn: string | null): string {
  return issuedOn ?? "0000-01-01";
}

export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

/** A stored timestamp as the ISO string the wire contract sends. */
export function isoDateTime(value: Date | string): string {
  return new Date(value).toISOString();
}

export function formatItDate(iso: string): string {
  const [year, month, day] = iso.split("-");
  return `${day}/${month}/${year}`;
}

export function formatEuro(cents: number | null | undefined): string | null {
  if (cents == null) return null;
  return `${(cents / 100).toFixed(2).replace(".", ",")} €`;
}

/** True when the caller sent the key at all, `null` included. */
export function hasField<T extends object>(input: T, key: keyof T): boolean {
  return input[key] !== undefined;
}

export function cardLabel(type: CardType, tier: CardTier | null): string {
  return tier ? `${CARD_TYPE_LABELS[type]} ${CARD_TIER_LABELS[tier]}` : CARD_TYPE_LABELS[type];
}

export function cardSummary(type: CardType, tier: CardTier | null, cardNumber: string | null, expiresOn: string): string {
  const parts = [cardLabel(type, tier)];
  if (cardNumber) parts.push(`N. ${cardNumber}`);
  parts.push(`scade il ${formatItDate(expiresOn)}`);
  return parts.join(" · ");
}

/**
 * Renewal state is a view over one card type: the latest expiry among the cards
 * of that type wins, and every other type is ignored. AMA by default, so the
 * server and the MCP tools always speak about the same document.
 */
export function renewalOf(
  cards: MemberCard[],
  type: CardType = "ama",
): { renewalState: RenewalState; validUntil: string | null } {
  const typed = cards.filter((card) => card.type === type);
  if (typed.length === 0) return { renewalState: "not_carded", validUntil: null };

  const validUntil = typed.reduce((latest, card) => (card.expiresOn > latest ? card.expiresOn : latest), "");
  const today = todayIso();
  if (validUntil < today) return { renewalState: "expired", validUntil };
  if (validUntil <= addDays(today, EXPIRING_WINDOW_DAYS)) return { renewalState: "expiring", validUntil };
  return { renewalState: "valid", validUntil };
}

/**
 * Attributes still missing, in COMPLETION_FIELDS order: the UI and the
 * assistant use this to nudge without blocking registration.
 */
export function missingFieldsOf(record: Partial<Record<CompletionField, unknown>>): CompletionField[] {
  return COMPLETION_FIELDS.filter((field) => !record[field]);
}

export interface FieldChange {
  label: string;
  before: string | null;
  after: string | null;
}

export function oneLine(value: string | null): string {
  const text = (value ?? "").replace(/\s+/g, " ").trim();
  return text.length === 0 ? "—" : text;
}

/**
 * The one comparison rule behind every audit diff: a value that did not move
 * is not a change, and `null` reads the same as an empty string.
 */
export function diffRecorder(
  changes: FieldChange[],
): (label: string, before: string | null, after: string | null) => void {
  return (label, before, after) => {
    if ((before ?? "") !== (after ?? "")) changes.push({ label, before, after });
  };
}

/** Human-readable diff, stored in `audit_log.detail` and shown in the UI. */
export function formatChanges(changes: FieldChange[]): string {
  return changes.map((change) => `${change.label}: ${oneLine(change.before)} → ${oneLine(change.after)}`).join("; ");
}
