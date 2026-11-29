import { sqliteTable, text, integer, index, uniqueIndex } from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";
import { CARD_TIERS, CARD_TYPES, MEMBER_STATUSES, RUOLI } from "../domain/member-fields";

/**
 * Association members. Identity, birthplace, contacts, the role the association
 * uses for them, and the two communication flags. Cards live in `member_cards`
 * and belong to this aggregate: they are only written through the member store.
 *
 * Medical data and other art. 9 GDPR categories are deliberately absent: the
 * register does not need them and should not become a place where they end up.
 */
export const members = sqliteTable(
  "members",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    /** ISO date (YYYY-MM-DD). Italian `gg/mm/aaaa` is accepted at the edges. */
    birthDate: text("birth_date"),
    birthPlace: text("birth_place"),
    /** Two-letter province, only meaningful for Italian comuni. */
    birthProvince: text("birth_province"),
    /** ISO code or country name: members can be born abroad. */
    birthCountry: text("birth_country"),
    email: text("email"),
    phone: text("phone"),
    /** Fiscal code: the only reliable way to tell two same-named people apart. */
    codiceFiscale: text("codice_fiscale"),
    ruolo: text("ruolo", { enum: RUOLI }).notNull().default("socio"),
    status: text("status", { enum: MEMBER_STATUSES }).notNull().default("active"),
    /** True once the person has been added to the association's WhatsApp group. */
    whatsappGroup: integer("whatsapp_group", { mode: "boolean" }).notNull().default(false),
    /** ISO date the welcome email was sent, null when it has not been sent. */
    welcomeEmailSentAt: text("welcome_email_sent_at"),
    /** ISO date the person joined. Nullable: often unknown at registration. */
    joinedAt: text("joined_at"),
    notes: text("notes"),
    /**
     * Soft delete. Archiving a member sets this and `status = former`; nothing
     * is ever removed from the register, so cards and history stay readable.
     */
    deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (table) => [
    index("members_name_idx").on(table.name),
    // SQLite allows several NULLs in a unique index, so optional stays optional.
    uniqueIndex("members_codice_fiscale_idx").on(table.codiceFiscale),
    // The list hides former members by default.
    index("members_status_idx").on(table.status),
  ],
);

/**
 * One row per card ever issued. Renewals add rows instead of overwriting, so
 * the association keeps the full tesseramento history.
 *
 * `expiresOn` is always present: when the issue date is known but the expiry is
 * not, the domain derives a long-lived expiration instead of storing null.
 */
export const memberCards = sqliteTable(
  "member_cards",
  {
    id: text("id").primaryKey(),
    memberId: text("member_id")
      .notNull()
      .references(() => members.id, { onDelete: "cascade" }),
    type: text("type", { enum: CARD_TYPES }).notNull(),
    /** Only for `ama` cards. */
    tier: text("tier", { enum: CARD_TIERS }),
    /** Opaque text: numbering changes every year and per issuer. */
    cardNumber: text("card_number"),
    issuedOn: text("issued_on"),
    expiresOn: text("expires_on").notNull(),
    /** Amount printed on this card, in euro cents. 0 means "omaggio". */
    amountCents: integer("amount_cents"),
    /** Mora charged with this card's renewal, in euro cents. */
    feeCents: integer("fee_cents"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (table) => [
    index("member_cards_member_idx").on(table.memberId, table.type),
    index("member_cards_expiry_idx").on(table.expiresOn),
  ],
);

/**
 * Append-only trail of every mutation, whether it came from the web UI or from
 * an AI assistant through MCP. This is what makes assistant-driven edits
 * auditable.
 */
export const auditLog = sqliteTable(
  "audit_log",
  {
    id: text("id").primaryKey(),
    actorId: text("actor_id"),
    actorLabel: text("actor_label").notNull(),
    source: text("source", { enum: ["web", "mcp"] }).notNull(),
    action: text("action").notNull(),
    memberId: text("member_id"),
    detail: text("detail"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (table) => [index("audit_log_created_at_idx").on(table.createdAt)],
);
