import { and, asc, desc, eq, isNull, like, ne, or, sql, type SQL } from "drizzle-orm";
import type { AppDb } from "../db";
import { auditLog, cardNumerators, memberCards, members } from "../db/schema";
import { recordAudit, type Actor } from "./audit";
import { NotFoundError } from "./errors";
import {
  CARD_TIER_LABELS,
  CARD_TYPE_LABELS,
  RUOLO_LABELS,
  STATUS_LABELS,
  type CardType,
  type CompletionField,
  type MemberStatus,
  type RenewalState,
  type Ruolo,
} from "./member-fields";
import {
  ARCHIVED_MEMBER,
  CARD_NOT_FOUND,
  COUNTRY_MAX,
  MEMBER_NOT_FOUND,
  MemberError,
  PLACE_MAX,
  assertExpiryOrder,
  cardLabel,
  cardSummary,
  formatChanges,
  formatEuro,
  formatItDate,
  hasField,
  missingFieldsOf,
  normalizeBoolean,
  normalizeCardNumber,
  normalizeCardTier,
  normalizeCardType,
  normalizeCents,
  normalizeCodiceFiscale,
  normalizeDate,
  normalizeEmail,
  normalizeName,
  normalizeNotes,
  normalizePhone,
  normalizeProvince,
  normalizeRuolo,
  normalizeStatus,
  normalizeText,
  renewalOf,
  resolveExpiry,
  type FieldChange,
  type MemberCard,
  type MemberInput,
} from "./member-rules";
import { activeNumeratorFor } from "./numerators";
import { planCardNumber } from "./numerator-rules";

// The pure rules live in ./member-rules so they can be unit-tested in node;
// these re-exports keep the existing import sites working unchanged.
export { CARD_NOT_FOUND, MEMBER_NOT_FOUND, MemberError } from "./member-rules";
export type { MemberCard, MemberInput } from "./member-rules";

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

export interface CardInput {
  type?: string | null;
  tier?: string | null;
  cardNumber?: string | null;
  issuedOn?: string | null;
  expiresOn?: string | null;
  amountCents?: number | string | null;
  feeCents?: number | string | null;
}

export type { Actor };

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
    // The API's renewalState is always the AMA card: the SPA recomputes it for
    // whichever card type the list is currently showing.
    ...renewalOf(cards, "ama"),
    missingFields: missingFieldsOf(row),
    createdAt: new Date(row.createdAt).toISOString(),
    updatedAt: new Date(row.updatedAt).toISOString(),
  };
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

/**
 * The single write path for members and their cards. Both the REST API (web
 * UI) and the MCP tools go through these functions, so validation, timestamps
 * and auditing cannot drift between the two front doors.
 */
export function memberStore(db: AppDb) {
  const readMember = async (id: string): Promise<Member | null> => {
    const [row] = await db.select().from(members).where(eq(members.id, id)).limit(1);
    if (!row) return null;

    const cardRows = await db
      .select()
      .from(memberCards)
      .where(eq(memberCards.memberId, id))
      .orderBy(asc(memberCards.type), desc(memberCards.expiresOn));
    return toMember(row, cardRows.map(toCard));
  };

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

    get: readMember,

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
      await recordAudit(db, actor, "members.create", values.id, `Creato: ${name} (${RUOLO_LABELS[ruolo]})`);

      const created = await readMember(values.id as string);
      if (!created) throw new NotFoundError(MEMBER_NOT_FOUND);
      return created;
    },

    async update(id: string, input: MemberInput, actor: Actor): Promise<Member> {
      const existing = await readMember(id);
      if (!existing) throw new NotFoundError(MEMBER_NOT_FOUND);

      const patch: Partial<typeof members.$inferInsert> = {};
      const changes: FieldChange[] = [];
      const diff = (label: string, before: string | null, after: string | null) => {
        if ((before ?? "") !== (after ?? "")) changes.push({ label, before, after });
      };

      if (hasField(input, "name")) {
        if (typeof input.name !== "string") throw new MemberError("Il nome non può essere vuoto.");
        const name = normalizeName(input.name);
        diff("Nome", existing.name, name);
        patch.name = name;
      }

      if (hasField(input, "birthDate")) {
        const birthDate = normalizeDate(input.birthDate, "Data di nascita");
        diff("Data di nascita", existing.birthDate, birthDate);
        patch.birthDate = birthDate;
      }

      if (hasField(input, "birthPlace")) {
        const birthPlace = normalizeText(input.birthPlace, PLACE_MAX, "Luogo di nascita");
        diff("Luogo di nascita", existing.birthPlace, birthPlace);
        patch.birthPlace = birthPlace;
      }

      if (hasField(input, "birthProvince")) {
        const birthProvince = normalizeProvince(input.birthProvince);
        diff("Provincia di nascita", existing.birthProvince, birthProvince);
        patch.birthProvince = birthProvince;
      }

      if (hasField(input, "birthCountry")) {
        const birthCountry = normalizeText(input.birthCountry, COUNTRY_MAX, "Paese di nascita");
        diff("Paese di nascita", existing.birthCountry, birthCountry);
        patch.birthCountry = birthCountry;
      }

      if (hasField(input, "email")) {
        const email = normalizeEmail(input.email);
        diff("Email", existing.email, email);
        patch.email = email;
      }

      if (hasField(input, "phone")) {
        const phone = normalizePhone(input.phone);
        diff("Telefono", existing.phone, phone);
        patch.phone = phone;
      }

      if (hasField(input, "codiceFiscale")) {
        const codiceFiscale = normalizeCodiceFiscale(input.codiceFiscale);
        if (codiceFiscale && codiceFiscale !== existing.codiceFiscale) {
          await assertFiscalCodeFree(db, codiceFiscale, id);
        }
        diff("Codice fiscale", existing.codiceFiscale, codiceFiscale);
        patch.codiceFiscale = codiceFiscale;
      }

      if (hasField(input, "ruolo")) {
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

      if (hasField(input, "status")) {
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

      if (hasField(input, "whatsappGroup")) {
        const whatsappGroup = normalizeBoolean(input.whatsappGroup);
        diff("Gruppo WhatsApp", existing.whatsappGroup ? "Sì" : "No", whatsappGroup ? "Sì" : "No");
        patch.whatsappGroup = whatsappGroup;
      }

      if (hasField(input, "welcomeEmailSentAt")) {
        const welcomeEmailSentAt = normalizeDate(input.welcomeEmailSentAt, "Email di benvenuto");
        diff("Email di benvenuto", existing.welcomeEmailSentAt, welcomeEmailSentAt);
        patch.welcomeEmailSentAt = welcomeEmailSentAt;
      }

      if (hasField(input, "joinedAt")) {
        const joinedAt = normalizeDate(input.joinedAt, "Data di iscrizione");
        diff("Iscritto il", existing.joinedAt, joinedAt);
        patch.joinedAt = joinedAt;
      }

      if (hasField(input, "notes")) {
        const notes = normalizeNotes(input.notes);
        diff("Note", existing.notes, notes);
        patch.notes = notes;
      }

      if (changes.length === 0) return existing;

      patch.updatedAt = new Date();
      await db.update(members).set(patch).where(eq(members.id, id));
      await recordAudit(db, actor, "members.update", id, formatChanges(changes));

      const updated = await readMember(id);
      if (!updated) throw new NotFoundError(MEMBER_NOT_FOUND);
      return updated;
    },

    /**
     * Soft delete: the member and their cards stay in the register, hidden from
     * the default list, and can be restored later.
     */
    async remove(id: string, actor: Actor): Promise<Member> {
      const existing = await readMember(id);
      if (!existing) throw new NotFoundError(MEMBER_NOT_FOUND);
      if (existing.deletedAt) return existing;

      const now = new Date();
      await db
        .update(members)
        .set({ status: "former", deletedAt: now, updatedAt: now })
        .where(eq(members.id, id));
      await recordAudit(
        db,
        actor,
        "members.delete",
        id,
        `Archiviato: ${existing.name} (tessere conservate: ${existing.cards.length})`,
      );
      const updated = await readMember(id);
      if (!updated) throw new NotFoundError(MEMBER_NOT_FOUND);
      return updated;
    },

    async restore(id: string, actor: Actor): Promise<Member> {
      const existing = await readMember(id);
      if (!existing) throw new NotFoundError(MEMBER_NOT_FOUND);
      if (!existing.deletedAt) throw new MemberError("L'associato non è archiviato.");

      const now = new Date();
      await db
        .update(members)
        .set({ status: "active", deletedAt: null, updatedAt: now })
        .where(eq(members.id, id));
      await recordAudit(db, actor, "members.restore", id, `Ripristinato: ${existing.name}`);
      const updated = await readMember(id);
      if (!updated) throw new NotFoundError(MEMBER_NOT_FOUND);
      return updated;
    },

    async addCard(memberId: string, input: CardInput, actor: Actor): Promise<Member> {
      const member = await readMember(memberId);
      if (!member) throw new NotFoundError(MEMBER_NOT_FOUND);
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

      if (plan.consume) {
        /**
         * The insert reads the number inside the statement, and the increment
         * runs in the same D1 batch: one batch is one transaction, so a card
         * that fails to save leaves no hole in the numbering.
         */
        await db.batch([
          db.insert(memberCards).values({
            ...values,
            cardNumber: sql`(select cast(next_value as text) from card_numerators where card_type = ${type} and deleted_at is null)`,
          }),
          db
            .update(cardNumerators)
            .set({ nextValue: sql`${cardNumerators.nextValue} + 1`, updatedAt: now })
            .where(and(eq(cardNumerators.cardType, type), isNull(cardNumerators.deletedAt))),
        ]);
      } else {
        await db.insert(memberCards).values({ ...values, cardNumber: plan.cardNumber });
      }

      // The number the card actually received, for the audit line: a concurrent
      // creation may have advanced the counter since it was read here.
      const [stored] = await db
        .select({ cardNumber: memberCards.cardNumber })
        .from(memberCards)
        .where(eq(memberCards.id, cardId))
        .limit(1);
      await recordAudit(
        db,
        actor,
        "members.cards.create",
        memberId,
        `Aggiunta: ${cardSummary(type, tier, stored?.cardNumber ?? plan.cardNumber, expiresOn)}`,
      );

      const updated = await readMember(memberId);
      if (!updated) throw new NotFoundError(MEMBER_NOT_FOUND);
      return updated;
    },

    async updateCard(memberId: string, cardId: string, input: CardInput, actor: Actor): Promise<Member> {
      const member = await readMember(memberId);
      if (!member) throw new NotFoundError(MEMBER_NOT_FOUND);
      if (member.deletedAt) throw new MemberError(ARCHIVED_MEMBER);

      const card = member.cards.find((item) => item.id === cardId);
      if (!card) throw new NotFoundError(CARD_NOT_FOUND);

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
      await recordAudit(
        db,
        actor,
        "members.cards.update",
        memberId,
        `${cardLabel(type, tier)}: ${formatChanges(changes)}`,
      );

      const updated = await readMember(memberId);
      if (!updated) throw new NotFoundError(MEMBER_NOT_FOUND);
      return updated;
    },

    /** Removing a card fixes a data-entry mistake; the audit log keeps the detail. */
    async removeCard(memberId: string, cardId: string, actor: Actor): Promise<Member> {
      const member = await readMember(memberId);
      if (!member) throw new NotFoundError(MEMBER_NOT_FOUND);
      if (member.deletedAt) throw new MemberError(ARCHIVED_MEMBER);

      const card = member.cards.find((item) => item.id === cardId);
      if (!card) throw new NotFoundError(CARD_NOT_FOUND);

      await db.delete(memberCards).where(eq(memberCards.id, card.id));
      await recordAudit(
        db,
        actor,
        "members.cards.delete",
        memberId,
        `Rimossa: ${cardSummary(card.type, card.tier, card.cardNumber, card.expiresOn)}`,
      );

      const updated = await readMember(memberId);
      if (!updated) throw new NotFoundError(MEMBER_NOT_FOUND);
      return updated;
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
