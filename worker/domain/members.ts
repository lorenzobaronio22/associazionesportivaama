import { and, asc, desc, eq, isNull, like, ne, or, type SQL } from "drizzle-orm";
import type { AppDb } from "../db";
import { auditLog, members } from "../db/schema";
import { recordAudit, type Actor } from "./audit";
import { NotFoundError } from "./errors";
import { memberCardStore } from "./member-cards";
import {
  loadCards,
  readMember,
  readMemberOrThrow,
  toMember,
  type Member,
} from "./member-records";
import { DEFAULT_RUOLO, DEFAULT_STATUS, RUOLO_LABELS, STATUS_LABELS } from "./member-fields";
import {
  COUNTRY_MAX,
  MEMBER_NOT_FOUND,
  MemberError,
  PLACE_MAX,
  diffRecorder,
  formatChanges,
  hasField,
  normalizeBoolean,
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
  type FieldChange,
  type MemberInput,
} from "./member-rules";

// The pure rules live in ./member-rules so they can be unit-tested in node;
// these re-exports keep the existing import sites working unchanged.
export { CARD_NOT_FOUND, MEMBER_NOT_FOUND, MemberError } from "./member-rules";
export type { MemberCard, MemberInput } from "./member-rules";
export type { CardInput } from "./member-cards";
export type { Member } from "./member-records";

/** The optional text attributes `update` accepts; the audit label is per field. */
type TextKey = Exclude<keyof MemberInput, "name" | "ruolo" | "status" | "whatsappGroup">;

export type { Actor };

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

/** The member half of the write path: the register's own attributes. */
function memberRecordStore(db: AppDb) {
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

    get: (id: string) => readMember(db, id),

    async create(input: MemberInput, actor: Actor): Promise<Member> {
      if (typeof input.name !== "string" || input.name.trim().length === 0) {
        throw new MemberError("Il nome è obbligatorio.");
      }

      const name = normalizeName(input.name);
      const ruolo = normalizeRuolo(input.ruolo, DEFAULT_RUOLO);

      const id = crypto.randomUUID();
      const values: typeof members.$inferInsert = {
        id,
        name,
        birthDate: normalizeDate(input.birthDate, "Data di nascita"),
        birthPlace: normalizeText(input.birthPlace, PLACE_MAX, "Luogo di nascita"),
        birthProvince: normalizeProvince(input.birthProvince),
        birthCountry: normalizeText(input.birthCountry, COUNTRY_MAX, "Paese di nascita"),
        email: normalizeEmail(input.email),
        phone: normalizePhone(input.phone),
        codiceFiscale: normalizeCodiceFiscale(input.codiceFiscale),
        ruolo,
        status: normalizeStatus(input.status, DEFAULT_STATUS),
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

      return readMemberOrThrow(db, id);
    },

    async update(id: string, input: MemberInput, actor: Actor): Promise<Member> {
      const existing = await readMember(db, id);
      if (!existing) throw new NotFoundError(MEMBER_NOT_FOUND);

      const patch: Partial<typeof members.$inferInsert> = {};
      const changes: FieldChange[] = [];
      const diff = diffRecorder(changes);

      if (hasField(input, "name")) {
        if (typeof input.name !== "string") throw new MemberError("Il nome non può essere vuoto.");
        const name = normalizeName(input.name);
        diff("Nome", existing.name, name);
        patch.name = name;
      }

      const textFields: Partial<typeof members.$inferInsert> = {};
      /** Normalizes one optional text field, diffs it against the record, keeps it. */
      const patchText = (
        key: TextKey,
        label: string,
        normalize: (value: string | null | undefined) => string | null,
      ) => {
        if (!hasField(input, key)) return;
        const value = normalize(input[key]);
        diff(label, existing[key], value);
        textFields[key] = value;
      };

      patchText("birthDate", "Data di nascita", (value) => normalizeDate(value, "Data di nascita"));
      patchText("birthPlace", "Luogo di nascita", (value) =>
        normalizeText(value, PLACE_MAX, "Luogo di nascita"),
      );
      patchText("birthProvince", "Provincia di nascita", normalizeProvince);
      patchText("birthCountry", "Paese di nascita", (value) =>
        normalizeText(value, COUNTRY_MAX, "Paese di nascita"),
      );
      patchText("email", "Email", normalizeEmail);
      patchText("phone", "Telefono", normalizePhone);

      // The fiscal code also has to be free: that check needs the database, so
      // this one field keeps its own branch next to the text-field helper above.
      if (hasField(input, "codiceFiscale")) {
        const codiceFiscale = normalizeCodiceFiscale(input.codiceFiscale);
        if (codiceFiscale && codiceFiscale !== existing.codiceFiscale) {
          await assertFiscalCodeFree(db, codiceFiscale, id);
        }
        diff("Codice fiscale", existing.codiceFiscale, codiceFiscale);
        textFields.codiceFiscale = codiceFiscale;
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

      patchText("welcomeEmailSentAt", "Email di benvenuto", (value) =>
        normalizeDate(value, "Email di benvenuto"),
      );
      patchText("joinedAt", "Iscritto il", (value) => normalizeDate(value, "Data di iscrizione"));
      patchText("notes", "Note", normalizeNotes);

      if (changes.length === 0) return existing;

      Object.assign(patch, textFields);
      patch.updatedAt = new Date();
      await db.update(members).set(patch).where(eq(members.id, id));
      await recordAudit(db, actor, "members.update", id, formatChanges(changes));

      return readMemberOrThrow(db, id);
    },

    /**
     * Soft delete: the member and their cards stay in the register, hidden from
     * the default list, and can be restored later.
     */
    async remove(id: string, actor: Actor): Promise<Member> {
      const existing = await readMember(db, id);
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
      return readMemberOrThrow(db, id);
    },

    async restore(id: string, actor: Actor): Promise<Member> {
      const existing = await readMember(db, id);
      if (!existing) throw new NotFoundError(MEMBER_NOT_FOUND);
      if (!existing.deletedAt) throw new MemberError("L'associato non è archiviato.");

      const now = new Date();
      await db
        .update(members)
        .set({ status: "active", deletedAt: null, updatedAt: now })
        .where(eq(members.id, id));
      await recordAudit(db, actor, "members.restore", id, `Ripristinato: ${existing.name}`);
      return readMemberOrThrow(db, id);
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

/**
 * The single write path for members and their cards. Both the REST API (web
 * UI) and the MCP tools go through these functions, so validation, timestamps
 * and auditing cannot drift between the two front doors.
 *
 * The aggregate is two halves — the register's own attributes and its cards —
 * joined here, so callers keep one store while each half stays readable.
 */
export function memberStore(db: AppDb) {
  return { ...memberRecordStore(db), ...memberCardStore(db) };
}

export type MemberStore = ReturnType<typeof memberStore>;
