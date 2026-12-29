import { sqliteTable, text, integer, index, uniqueIndex, check } from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";
import {
  CONTRIBUTION_KINDS,
  ISSUERS,
  SERVICE_CATEGORIES,
  VAT_REGIMES,
} from "../domain/catalog-fields";
import {
  CARD_TIERS,
  CARD_TYPES,
  DEFAULT_RUOLO,
  DEFAULT_STATUS,
  MEMBER_STATUSES,
  RUOLI,
} from "../domain/member-fields";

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
    ruolo: text("ruolo", { enum: RUOLI }).notNull().default(DEFAULT_RUOLO),
    status: text("status", { enum: MEMBER_STATUSES }).notNull().default(DEFAULT_STATUS),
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
 * The counter behind card numbering. Its name is the card type it numbers, and
 * `nextValue` is the number the next card of that type will get. Only one row
 * per card type may be active at a time: card creation reads and advances that
 * row in the same batch as the card insert, so the series has no holes.
 */
export const cardNumerators = sqliteTable(
  "card_numerators",
  {
    id: text("id").primaryKey(),
    cardType: text("card_type", { enum: CARD_TYPES }).notNull(),
    /** Positive integer: the number the next card will carry. */
    nextValue: integer("next_value").notNull(),
    /**
     * Soft delete. Archiving frees the card type for a new numerator; the row
     * stays and can be restored while no other numerator took its place.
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
    // One active numerator per card type; archived rows do not block a new one.
    uniqueIndex("card_numerators_active_type_idx")
      .on(table.cardType)
      .where(sql`${table.deletedAt} is null`),
  ],
);

/**
 * A catalogue entry: the service as the association sells it ("Retreat sul Lago
 * Maggiore"), not a date. Prices live on the edition, never here, so there is
 * one place that decides what a season costs.
 */
export const services = sqliteTable(
  "services",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    category: text("category", { enum: SERVICE_CATEGORIES }).notNull(),
    description: text("description"),
    /**
     * Soft delete, as for every other record. Archiving hides the service from
     * the catalogue and keeps its editions readable; a restore brings it back.
     * Only a service without editions still in the catalogue can be archived.
     */
    deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (table) => [index("services_category_idx").on(table.category, table.name)],
);

/**
 * When and where one service actually happens. An edition belongs to its
 * service: it is never moved to another one while it has participants, because
 * that would rewrite what those people attended.
 *
 * `priceCents` is the suggested amount for this edition; what a person actually
 * owes is on their participation. Links live in `edition_links`, one row each.
 */
export const editions = sqliteTable(
  "editions",
  {
    id: text("id").primaryKey(),
    serviceId: text("service_id")
      .notNull()
      .references(() => services.id, { onDelete: "restrict" }),
    /** Optional display title; the service name stays the catalogue entry. */
    title: text("title"),
    /** ISO date: the first day, and the date the VAT rule looks at. */
    startsOn: text("starts_on").notNull(),
    /** ISO date, null for a one-day edition. */
    endsOn: text("ends_on"),
    location: text("location"),
    /** The body the edition is run under; informational, never a VAT input. */
    issuer: text("issuer", { enum: ISSUERS }),
    priceCents: integer("price_cents"),
    notes: text("notes"),
    /**
     * Soft delete. Removing an edition archives it here and cancels its active
     * registrations, so the roster history stays readable and the edition can
     * be restored.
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
    index("editions_service_idx").on(table.serviceId, table.startsOn),
    index("editions_start_idx").on(table.startsOn),
  ],
);

/**
 * One web link attached to an edition (the programme, the map, a form). An
 * edition can have zero or many links, so they live in their own table: the
 * list is read and paginated by edition without touching the edition row.
 *
 * Soft delete, as for every other record: an archived link can be restored and
 * the audit trail names it.
 */
export const editionLinks = sqliteTable(
  "edition_links",
  {
    id: text("id").primaryKey(),
    editionId: text("edition_id")
      .notNull()
      .references(() => editions.id, { onDelete: "restrict" }),
    name: text("name").notNull(),
    description: text("description"),
    url: text("url").notNull(),
    deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (table) => [index("edition_links_edition_idx").on(table.editionId, table.name)],
);

/**
 * One member's registration to one edition, with what they contribute and the
 * VAT regime frozen at the moment it was registered. The regime is not a live
 * computation: a card corrected years later must not change the tax treatment
 * of a past registration.
 *
 * `cancelledAt` is a reversible cancellation, not a delete: the roster keeps
 * showing who pulled out, and re-registering the same person is possible.
 */
export const participations = sqliteTable(
  "participations",
  {
    id: text("id").primaryKey(),
    editionId: text("edition_id")
      .notNull()
      .references(() => editions.id, { onDelete: "restrict" }),
    memberId: text("member_id")
      .notNull()
      .references(() => members.id, { onDelete: "cascade" }),
    contributionKind: text("contribution_kind", { enum: CONTRIBUTION_KINDS })
      .notNull()
      .default("standard"),
    /** Euro cents. Null means "not decided yet", 0 with `free` means gratis. */
    amountCents: integer("amount_cents"),
    /** Null means "to be determined": the domain never guesses a tax regime. */
    vatRegime: text("vat_regime", { enum: VAT_REGIMES }),
    /** Why the regime is what it is: the card quoted, or "Forzato: <motivo>". */
    vatBasis: text("vat_basis"),
    cancelledAt: integer("cancelled_at", { mode: "timestamp_ms" }),
    notes: text("notes"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (table) => [
    // One active registration per member and edition; a cancelled one frees the
    // slot so the person can be registered again.
    uniqueIndex("participations_edition_member_idx")
      .on(table.editionId, table.memberId)
      .where(sql`${table.cancelledAt} is null`),
    index("participations_member_idx").on(table.memberId),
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

/**
 * Public registration requests from the project site. They share the single
 * "ama" database with the management data but keep their own table and unique
 * constraint per project and normalized email address.
 */
export const formRequests = sqliteTable(
  "form_requests",
  {
    id: text("id").primaryKey(),
    project: text("project").notNull(),
    email: text("email").notNull(),
    name: text("name").notNull(),
    city: text("city"),
    newsOptIn: integer("news_opt_in").notNull(),
    noticeVersion: text("notice_version").notNull(),
    acceptedAt: text("accepted_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    status: text("status", { enum: ["pending", "sent", "needs_review"] }).notNull().default("pending"),
    lastEnqueuedAt: text("last_enqueued_at"),
    providerId: text("provider_id"),
    sentAt: text("sent_at"),
  },
  (table) => [
    uniqueIndex("form_requests_project_email_idx").on(table.project, table.email),
    index("form_requests_pending").on(table.status, table.lastEnqueuedAt),
    check("form_requests_news_opt_in_check", sql`${table.newsOptIn} IN (0, 1)`),
    check("form_requests_status_check", sql`${table.status} IN ('pending', 'sent', 'needs_review')`),
  ],
);
