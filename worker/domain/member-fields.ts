/**
 * The member vocabulary, shared by the domain, the MCP tools and the web UI.
 *
 * Values stored in the database and exchanged over the API are stable English
 * keys. The `*_LABELS` maps hold Italian copy: they are user-facing text, used
 * for badges, select options and audit-log lines.
 */

/**
 * What the association calls a person in its register. One role per member,
 * whether or not they hold cards (a socio can hold a technician card).
 */
export const RUOLI = ["socio", "tesserato", "atleta", "volontario", "professionista", "sponsor", "associato"] as const;

export type Ruolo = (typeof RUOLI)[number];

/** The role a record gets when the caller does not name one. */
export const DEFAULT_RUOLO: Ruolo = "socio";

export const RUOLO_LABELS: Record<Ruolo, string> = {
  socio: "Socio",
  tesserato: "Tesserato",
  atleta: "Atleta",
  volontario: "Volontario",
  professionista: "Professionista",
  sponsor: "Sponsor",
  associato: "Associato",
};

/** Whether the person is currently part of the association. */
export const MEMBER_STATUSES = ["active", "suspended", "former"] as const;

export type MemberStatus = (typeof MEMBER_STATUSES)[number];

/** The status a record gets when the caller does not name one. */
export const DEFAULT_STATUS: MemberStatus = "active";

export const STATUS_LABELS: Record<MemberStatus, string> = {
  active: "Attivo",
  suspended: "Sospeso",
  former: "Cessato",
};

/**
 * Cards ("tessere") issued to a member. A card is a document with a number, a
 * validity period and its own amount; past cards are kept as history.
 */
export const CARD_TYPES = ["csen_member", "csen_technician", "ama"] as const;

export type CardType = (typeof CARD_TYPES)[number];

export const CARD_TYPE_LABELS: Record<CardType, string> = {
  csen_member: "Tessera CSEN",
  csen_technician: "Tessera tecnico CSEN",
  ama: "Tessera AMA",
};

/** AMA cards come in two levels. */
export const CARD_TIERS = ["gold", "silver"] as const;

export type CardTier = (typeof CARD_TIERS)[number];

export const CARD_TIER_LABELS: Record<CardTier, string> = {
  gold: "Gold",
  silver: "Silver",
};

/**
 * Renewal state of the AMA card, derived from its expiry date and never stored:
 * the register keeps documents, the state is a view over them. Cards of other
 * types do not affect it.
 */
export const RENEWAL_STATES = ["not_carded", "valid", "expiring", "expired"] as const;

export type RenewalState = (typeof RENEWAL_STATES)[number];

export const RENEWAL_STATE_LABELS: Record<RenewalState, string> = {
  not_carded: "Senza tessera",
  valid: "In corso",
  expiring: "In scadenza",
  expired: "Da rinnovare",
};

/** A card closer than this to its expiry is shown as "in scadenza". */
export const EXPIRING_WINDOW_DAYS = 30;

/**
 * Attributes that make a record actually usable. They are optional on purpose
 * (a name is enough to start), but the UI and the assistant surface what is
 * still missing.
 */
export const COMPLETION_FIELDS = [
  "birthDate",
  "birthPlace",
  "email",
  "phone",
  "codiceFiscale",
] as const;

export type CompletionField = (typeof COMPLETION_FIELDS)[number];

export const COMPLETION_FIELD_LABELS: Record<CompletionField, string> = {
  birthDate: "data di nascita",
  birthPlace: "luogo di nascita",
  email: "email",
  phone: "telefono",
  codiceFiscale: "codice fiscale",
};
