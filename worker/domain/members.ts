import { and, asc, desc, eq, isNull, like, ne, or, sql, type SQL } from "drizzle-orm";
import type { AppDb } from "../db";
import { auditLog, memberCards, members } from "../db/schema";
import {
  CARD_TIERS,
  CARD_TIER_LABELS,
  CARD_TYPES,
  CARD_TYPE_LABELS,
  COMPLETION_FIELDS,
  EXPIRING_WINDOW_DAYS,
  MEMBER_STATUSES,
  RUOLI,
  RUOLO_LABELS,
  STATUS_LABELS,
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
  /** Derived from the cards, never stored. */
  renewalState: RenewalState;
  /** Latest card expiry, null when the member has no cards. */
  validUntil: string | null;
  /** Attributes still missing, so the UI (and the assistant) can nudge. */
  missingFields: CompletionField[];
  createdAt: string;
  updatedAt: string;
}

/**
 * Everything a caller may send. On create only `name` is required; on update
 * any subset is accepted, `null` clears an optional value, `undefined` leaves
 * it untouched.
 */
export interface MemberInput {
  name?: string;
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

/** Card payload. Amounts are always euro cents, never decimals. */
export interface CardInput {
  type?: string | null;
  tier?: string | null;
  cardNumber?: string | null;
  issuedOn?: string | null;
  expiresOn?: string | null;
  amountCents?: number | string | null;
  feeCents?: number | string | null;
}

export interface Actor {
  id: string | null;
  label: string;
  source: "web" | "mcp";
}

export class MemberError extends Error {}

export const MEMBER_NOT_FOUND = "Associato non trovato.";
export const CARD_NOT_FOUND = "Tessera non trovata.";

const ARCHIVED_MEMBER = "L'associato è archiviato: ripristinalo prima di modificare le tessere.";

const NAME_MAX = 80;
const EMAIL_MAX = 160;
const PHONE_MAX = 32;
const NOTES_MAX = 500;
const CARD_NUMBER_MAX = 40;
const PLACE_MAX = 80;
const COUNTRY_MAX = 40;
const FISCAL_CODE_LENGTH = 16;
/** A card without an explicit expiry lives this long from its issue date. */
const CARD_LIFETIME_YEARS = 365;
/** 100.000 €, generous and keeps a typo from becoming a nine-digit amount. */
const MAX_CENTS = 10_000_000;

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const ITALIAN_DATE = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_PATTERN = /^[+()\d][\d\s().\-/]{4,}$/;
const FISCAL_CODE_PATTERN = /^[A-Z0-9]{16}$/;
const PROVINCE_PATTERN = /^[A-Z]{2}$/;

function normalizeName(input: string): string {
  const name = input.replace(/\s+/g, " ").trim();
  if (name.length === 0) throw new MemberError("Il nome non può essere vuoto.");
  if (name.length > NAME_MAX) throw new MemberError(`Il nome non può superare ${NAME_MAX} caratteri.`);
  return name;
}

/** Trims and collapses whitespace; an empty string means "no value". */
function normalizeText(value: string | null | undefined, max: number, label: string): string | null {
  if (value === null || value === undefined) return null;
  const text = value.replace(/\s+/g, " ").trim();
  if (text.length === 0) return null;
  if (text.length > max) throw new MemberError(`${label}: massimo ${max} caratteri.`);
  return text;
}

function normalizeNotes(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const text = value
    .replace(/\r\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (text.length === 0) return null;
  if (text.length > NOTES_MAX) throw new MemberError(`Note: massimo ${NOTES_MAX} caratteri.`);
  return text;
}

function normalizeEmail(value: string | null | undefined): string | null {
  const email = normalizeText(value, EMAIL_MAX, "Email")?.toLowerCase() ?? null;
  if (email && !EMAIL_PATTERN.test(email)) {
    throw new MemberError("Email non valida.");
  }
  return email;
}

function normalizePhone(value: string | null | undefined): string | null {
  const phone = normalizeText(value, PHONE_MAX, "Telefono");
  if (phone && !PHONE_PATTERN.test(phone)) {
    throw new MemberError("Telefono non valido: usa cifre, spazi e i simboli + - / ( ).");
  }
  return phone;
}

function normalizeCodiceFiscale(value: string | null | undefined): string | null {
  const raw = normalizeText(value, FISCAL_CODE_LENGTH + 8, "Codice fiscale");
  const codiceFiscale = raw?.replace(/\s+/g, "").toUpperCase() ?? null;
  if (codiceFiscale && !FISCAL_CODE_PATTERN.test(codiceFiscale)) {
    throw new MemberError(`Il codice fiscale deve avere ${FISCAL_CODE_LENGTH} caratteri alfanumerici.`);
  }
  return codiceFiscale;
}

function normalizeProvince(value: string | null | undefined): string | null {
  const province = normalizeText(value, 2, "Provincia")?.toUpperCase() ?? null;
  if (province && !PROVINCE_PATTERN.test(province)) {
    throw new MemberError("Provincia: usa la sigla di due lettere, per esempio VA.");
  }
  return province;
}

/**
 * Accepts `gg/mm/aaaa` (what people type) and `aaaa-mm-gg` (what the web form
 * sends), returns the ISO form used in the database. Rejects impossible dates,
 * and future dates unless the field allows them (card expiries do).
 */
function normalizeDate(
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

function normalizeRuolo(value: string | null | undefined, fallback: Ruolo): Ruolo {
  const key = value?.trim().toLowerCase();
  if (!key) return fallback;
  if (!RUOLI.includes(key as Ruolo)) {
    throw new MemberError(`Ruolo non valido: usa ${RUOLI.join(", ")}.`);
  }
  return key as Ruolo;
}

function normalizeStatus(value: string | null | undefined, fallback: MemberStatus): MemberStatus {
  const key = value?.trim().toLowerCase();
  if (!key) return fallback;
  if (!MEMBER_STATUSES.includes(key as MemberStatus)) {
    throw new MemberError(`Stato non valido: usa ${MEMBER_STATUSES.join(", ")}.`);
  }
  return key as MemberStatus;
}

function normalizeBoolean(value: boolean | null | undefined): boolean {
  return value === true;
}

function normalizeCents(value: number | string | null | undefined, label: string): number | null {
  if (value === null || value === undefined) return null;
  const amount = typeof value === "number" ? value : Number(String(value).replace(",", "."));
  if (!Number.isFinite(amount) || amount < 0) {
    throw new MemberError(`${label}: importo non valido.`);
  }
  const cents = Math.round(amount);
  if (cents > MAX_CENTS) throw new MemberError(`${label}: importo troppo alto.`);
  return cents;
}

function normalizeCardType(value: string | null | undefined): CardType {
  const key = value?.trim().toLowerCase();
  if (!key || !CARD_TYPES.includes(key as CardType)) {
    throw new MemberError(`Tipo tessera non valido: usa ${CARD_TYPES.join(", ")}.`);
  }
  return key as CardType;
}

function normalizeCardTier(value: string | null | undefined, type: CardType): CardTier | null {
  const key = typeof value === "string" ? value.trim().toLowerCase() : null;
  if (type !== "ama") {
    if (key) throw new MemberError("Il livello Gold/Silver vale solo per la tessera AMA.");
    return null;
  }
  if (!key) throw new MemberError("Indica il livello della tessera AMA: gold o silver.");
  if (!CARD_TIERS.includes(key as CardTier)) {
    throw new MemberError(`Livello tessera non valido: usa ${CARD_TIERS.join(", ")}.`);
  }
  return key as CardTier;
}

function normalizeCardNumber(value: string | null | undefined): string | null {
  return normalizeText(value, CARD_NUMBER_MAX, "Numero tessera")?.toUpperCase() ?? null;
}

function addYears(iso: string, years: number): string {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(Date.UTC(year + years, month - 1, day)).toISOString().slice(0, 10);
}

function addDays(iso: string, days: number): string {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

/**
 * A card always has an expiry: given one we keep it, otherwise the issue date
 * plus a very long lifetime stands for "no renewal needed in practice".
 */
function resolveExpiry(issuedOn: string | null, expiresOn: string | null): string {
  if (expiresOn) return expiresOn;
  if (!issuedOn) throw new MemberError("Indica la data di rilascio o la scadenza della tessera.");
  return addYears(issuedOn, CARD_LIFETIME_YEARS);
}

function assertExpiryOrder(issuedOn: string | null, expiresOn: string): void {
  if (issuedOn && expiresOn < issuedOn) {
    throw new MemberError("La scadenza della tessera non può precedere la data di rilascio.");
  }
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function formatItDate(iso: string): string {
  const [year, month, day] = iso.split("-");
  return `${day}/${month}/${year}`;
}

function formatEuro(cents: number | null): string | null {
  if (cents === null) return null;
  return `${(cents / 100).toFixed(2).replace(".", ",")} €`;
}

function has(input: MemberInput, key: keyof MemberInput): boolean {
  return (input as Record<string, unknown>)[key] !== undefined;
}

function cardLabel(type: CardType, tier: CardTier | null): string {
  return tier ? `${CARD_TYPE_LABELS[type]} ${CARD_TIER_LABELS[tier]}` : CARD_TYPE_LABELS[type];
}

function cardSummary(type: CardType, tier: CardTier | null, cardNumber: string | null, expiresOn: string): string {
  const parts = [cardLabel(type, tier)];
  if (cardNumber) parts.push(`N. ${cardNumber}`);
  parts.push(`scade il ${formatItDate(expiresOn)}`);
  return parts.join(" · ");
}

/**
 * Renewal state is a view over the cards: the one with the latest expiry wins.
 */
function renewalOf(cards: MemberCard[]): { renewalState: RenewalState; validUntil: string | null } {
  if (cards.length === 0) return { renewalState: "not_carded", validUntil: null };

  const validUntil = cards.reduce((latest, card) => (card.expiresOn > latest ? card.expiresOn : latest), "");
  const today = todayIso();
  if (validUntil < today) return { renewalState: "expired", validUntil };
  if (validUntil <= addDays(today, EXPIRING_WINDOW_DAYS)) return { renewalState: "expiring", validUntil };
  return { renewalState: "valid", validUntil };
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

function toMember(row: typeof members.$inferSelect, cards: MemberCard[]): Member {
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
    ...renewalOf(cards),
    missingFields: COMPLETION_FIELDS.filter((field) => !row[field]),
    createdAt: new Date(row.createdAt).toISOString(),
    updatedAt: new Date(row.updatedAt).toISOString(),
  };
}

interface FieldChange {
  label: string;
  before: string | null;
  after: string | null;
}

function oneLine(value: string | null): string {
  const text = (value ?? "").replace(/\s+/g, " ").trim();
  return text.length === 0 ? "—" : text;
}

/** Human-readable diff, stored in `audit_log.detail` and shown in the UI. */
function formatChanges(changes: FieldChange[]): string {
  return changes.map((change) => `${change.label}: ${oneLine(change.before)} → ${oneLine(change.after)}`).join("; ");
}

async function assertFiscalCodeFree(db: AppDb, codiceFiscale: string, ignoreId?: string) {
  const [row] = await db
    .select({ id: members.id, name: members.name })
    .from(members)
    .where(eq(members.codiceFiscale, codiceFiscale))
    .limit(1);
  if (row && row.id !== ignoreId) {
    throw new MemberError(`Il codice fiscale è già registrato per ${row.name}.`);
  }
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

  const start = issuedOn ?? "0000-01-01";
  const overlapping = rows.find(
    (row) =>
      row.id !== ignoreCardId && (row.issuedOn ?? "0000-01-01") <= expiresOn && start <= row.expiresOn,
  );
  if (overlapping) {
    throw new MemberError(
      `Esiste già una ${CARD_TYPE_LABELS[type]} valida in questo periodo (scade il ${formatItDate(overlapping.expiresOn)}). ` +
        "Registra il rinnovo dopo quella scadenza.",
    );
  }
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
 * The single write path for members and their cards. Both the REST API (web
 * UI) and the MCP tools go through these functions, so validation, timestamps
 * and auditing cannot drift between the two front doors.
 */
export function memberStore(db: AppDb) {
  return {
    /**
     * Members in alphabetical order. Former members — including archived ones —
     * are hidden unless `includeFormer` is set, which is how they are recovered.
     */
    async list(query?: string, options?: { includeFormer?: boolean }): Promise<Member[]> {
      const conditions: SQL[] = [];
      if (!options?.includeFormer) {
        conditions.push(ne(members.status, "former"), isNull(members.deletedAt));
      }

      const term = query?.trim().replace(/[%_]/g, "");
      if (term) {
        const pattern = `%${term}%`;
        const search = or(
          like(members.name, pattern),
          like(members.email, pattern),
          like(members.codiceFiscale, pattern),
        );
        if (search) conditions.push(search);
      }

      const rows = await db
        .select()
        .from(members)
        .where(and(...conditions))
        .orderBy(asc(members.name));

      const cardsByMember = await loadCards(
        db,
        rows.map((row) => row.id),
      );
      return rows.map((row) => toMember(row, cardsByMember.get(row.id) ?? []));
    },

    async get(id: string): Promise<Member | null> {
      const [row] = await db.select().from(members).where(eq(members.id, id)).limit(1);
      if (!row) return null;

      const cardRows = await db
        .select()
        .from(memberCards)
        .where(eq(memberCards.memberId, id))
        .orderBy(asc(memberCards.type), desc(memberCards.expiresOn));
      return toMember(row, cardRows.map(toCard));
    },

    async create(input: MemberInput, actor: Actor): Promise<Member> {
      if (typeof input.name !== "string" || input.name.trim().length === 0) {
        throw new MemberError("Il nome è obbligatorio.");
      }

      const name = normalizeName(input.name);
      const ruolo = normalizeRuolo(input.ruolo, "socio");

      const values: typeof members.$inferInsert = {
        id: crypto.randomUUID(),
        name,
        birthDate: normalizeDate(input.birthDate, "Data di nascita"),
        birthPlace: normalizeText(input.birthPlace, PLACE_MAX, "Luogo di nascita"),
        birthProvince: normalizeProvince(input.birthProvince),
        birthCountry: normalizeText(input.birthCountry, COUNTRY_MAX, "Paese di nascita"),
        email: normalizeEmail(input.email),
        phone: normalizePhone(input.phone),
        codiceFiscale: normalizeCodiceFiscale(input.codiceFiscale),
        ruolo,
        status: normalizeStatus(input.status, "active"),
        whatsappGroup: normalizeBoolean(input.whatsappGroup),
        welcomeEmailSentAt: normalizeDate(input.welcomeEmailSentAt, "Email di benvenuto"),
        // Unknown at registration is normal: the field stays empty.
        joinedAt: normalizeDate(input.joinedAt, "Data di iscrizione"),
        notes: normalizeNotes(input.notes),
      };

      if (values.codiceFiscale) await assertFiscalCodeFree(db, values.codiceFiscale);

      const now = new Date();
      values.createdAt = now;
      values.updatedAt = now;

      await db.insert(members).values(values);
      await record(db, actor, "members.create", values.id, `Creato: ${name} (${RUOLO_LABELS[ruolo]})`);

      const created = await this.get(values.id as string);
      if (!created) throw new MemberError(MEMBER_NOT_FOUND);
      return created;
    },

    async update(id: string, input: MemberInput, actor: Actor): Promise<Member> {
      const existing = await this.get(id);
      if (!existing) throw new MemberError(MEMBER_NOT_FOUND);

      const patch: Partial<typeof members.$inferInsert> = {};
      const changes: FieldChange[] = [];
      const diff = (label: string, before: string | null, after: string | null) => {
        if ((before ?? "") !== (after ?? "")) changes.push({ label, before, after });
      };

      if (has(input, "name")) {
        if (typeof input.name !== "string") throw new MemberError("Il nome non può essere vuoto.");
        const name = normalizeName(input.name);
        diff("Nome", existing.name, name);
        patch.name = name;
      }

      if (has(input, "birthDate")) {
        const birthDate = normalizeDate(input.birthDate, "Data di nascita");
        diff("Data di nascita", existing.birthDate, birthDate);
        patch.birthDate = birthDate;
      }

      if (has(input, "birthPlace")) {
        const birthPlace = normalizeText(input.birthPlace, PLACE_MAX, "Luogo di nascita");
        diff("Luogo di nascita", existing.birthPlace, birthPlace);
        patch.birthPlace = birthPlace;
      }

      if (has(input, "birthProvince")) {
        const birthProvince = normalizeProvince(input.birthProvince);
        diff("Provincia di nascita", existing.birthProvince, birthProvince);
        patch.birthProvince = birthProvince;
      }

      if (has(input, "birthCountry")) {
        const birthCountry = normalizeText(input.birthCountry, COUNTRY_MAX, "Paese di nascita");
        diff("Paese di nascita", existing.birthCountry, birthCountry);
        patch.birthCountry = birthCountry;
      }

      if (has(input, "email")) {
        const email = normalizeEmail(input.email);
        diff("Email", existing.email, email);
        patch.email = email;
      }

      if (has(input, "phone")) {
        const phone = normalizePhone(input.phone);
        diff("Telefono", existing.phone, phone);
        patch.phone = phone;
      }

      if (has(input, "codiceFiscale")) {
        const codiceFiscale = normalizeCodiceFiscale(input.codiceFiscale);
        if (codiceFiscale && codiceFiscale !== existing.codiceFiscale) {
          await assertFiscalCodeFree(db, codiceFiscale, id);
        }
        diff("Codice fiscale", existing.codiceFiscale, codiceFiscale);
        patch.codiceFiscale = codiceFiscale;
      }

      if (has(input, "ruolo")) {
        const ruolo = normalizeRuolo(input.ruolo, existing.ruolo);
        if (ruolo !== existing.ruolo) {
          changes.push({
            label: "Ruolo",
            before: RUOLO_LABELS[existing.ruolo],
            after: RUOLO_LABELS[ruolo],
          });
        }
        patch.ruolo = ruolo;
      }

      if (has(input, "status")) {
        const status = normalizeStatus(input.status, existing.status);
        if (status !== existing.status) {
          changes.push({
            label: "Stato",
            before: STATUS_LABELS[existing.status],
            after: STATUS_LABELS[status],
          });
        }
        patch.status = status;
      }

      if (has(input, "whatsappGroup")) {
        const whatsappGroup = normalizeBoolean(input.whatsappGroup);
        diff("Gruppo WhatsApp", existing.whatsappGroup ? "Sì" : "No", whatsappGroup ? "Sì" : "No");
        patch.whatsappGroup = whatsappGroup;
      }

      if (has(input, "welcomeEmailSentAt")) {
        const welcomeEmailSentAt = normalizeDate(input.welcomeEmailSentAt, "Email di benvenuto");
        diff("Email di benvenuto", existing.welcomeEmailSentAt, welcomeEmailSentAt);
        patch.welcomeEmailSentAt = welcomeEmailSentAt;
      }

      if (has(input, "joinedAt")) {
        const joinedAt = normalizeDate(input.joinedAt, "Data di iscrizione");
        diff("Iscritto il", existing.joinedAt, joinedAt);
        patch.joinedAt = joinedAt;
      }

      if (has(input, "notes")) {
        const notes = normalizeNotes(input.notes);
        diff("Note", existing.notes, notes);
        patch.notes = notes;
      }

      if (changes.length === 0) return existing;

      patch.updatedAt = new Date();
      await db.update(members).set(patch).where(eq(members.id, id));
      await record(db, actor, "members.update", id, formatChanges(changes));

      return (await this.get(id)) ?? existing;
    },

    /**
     * Soft delete: the member and their cards stay in the register, hidden from
     * the default list, and can be restored later.
     */
    async remove(id: string, actor: Actor): Promise<Member> {
      const existing = await this.get(id);
      if (!existing) throw new MemberError(MEMBER_NOT_FOUND);
      if (existing.deletedAt) return existing;

      const now = new Date();
      await db
        .update(members)
        .set({ status: "former", deletedAt: now, updatedAt: now })
        .where(eq(members.id, id));
      await record(
        db,
        actor,
        "members.delete",
        id,
        `Archiviato: ${existing.name} (tessere conservate: ${existing.cards.length})`,
      );
      return (await this.get(id)) ?? existing;
    },

    async restore(id: string, actor: Actor): Promise<Member> {
      const existing = await this.get(id);
      if (!existing) throw new MemberError(MEMBER_NOT_FOUND);
      if (!existing.deletedAt) throw new MemberError("L'associato non è archiviato.");

      const now = new Date();
      await db
        .update(members)
        .set({ status: "active", deletedAt: null, updatedAt: now })
        .where(eq(members.id, id));
      await record(db, actor, "members.restore", id, `Ripristinato: ${existing.name}`);
      return (await this.get(id)) ?? existing;
    },

    async addCard(memberId: string, input: CardInput, actor: Actor): Promise<Member> {
      const member = await this.get(memberId);
      if (!member) throw new MemberError(MEMBER_NOT_FOUND);
      if (member.deletedAt) throw new MemberError(ARCHIVED_MEMBER);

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
      await db.insert(memberCards).values({
        id: crypto.randomUUID(),
        memberId,
        type,
        tier,
        cardNumber,
        issuedOn,
        expiresOn,
        amountCents,
        feeCents,
        createdAt: now,
        updatedAt: now,
      });
      await record(
        db,
        actor,
        "members.cards.create",
        memberId,
        `Aggiunta: ${cardSummary(type, tier, cardNumber, expiresOn)}`,
      );

      return (await this.get(memberId)) ?? member;
    },

    async updateCard(memberId: string, cardId: string, input: CardInput, actor: Actor): Promise<Member> {
      const member = await this.get(memberId);
      if (!member) throw new MemberError(MEMBER_NOT_FOUND);
      if (member.deletedAt) throw new MemberError(ARCHIVED_MEMBER);

      const card = member.cards.find((item) => item.id === cardId);
      if (!card) throw new MemberError(CARD_NOT_FOUND);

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
      const diff = (label: string, before: string | null, after: string | null) => {
        if ((before ?? "") !== (after ?? "")) changes.push({ label, before, after });
      };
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
      await record(
        db,
        actor,
        "members.cards.update",
        memberId,
        `${cardLabel(type, tier)}: ${formatChanges(changes)}`,
      );

      return (await this.get(memberId)) ?? member;
    },

    /** Removing a card fixes a data-entry mistake; the audit log keeps the detail. */
    async removeCard(memberId: string, cardId: string, actor: Actor): Promise<Member> {
      const member = await this.get(memberId);
      if (!member) throw new MemberError(MEMBER_NOT_FOUND);
      if (member.deletedAt) throw new MemberError(ARCHIVED_MEMBER);

      const card = member.cards.find((item) => item.id === cardId);
      if (!card) throw new MemberError(CARD_NOT_FOUND);

      await db.delete(memberCards).where(eq(memberCards.id, card.id));
      await record(
        db,
        actor,
        "members.cards.delete",
        memberId,
        `Rimossa: ${cardSummary(card.type, card.tier, card.cardNumber, card.expiresOn)}`,
      );

      return (await this.get(memberId)) ?? member;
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

async function loadCards(db: AppDb, memberIds: string[]): Promise<Map<string, MemberCard[]>> {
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

export type MemberStore = ReturnType<typeof memberStore>;
