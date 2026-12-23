/**
 * The shapes every transport returns: the register's records as the API hands
 * them out. They are declared once, here, so the Worker, the MCP tools and the
 * SPA type one contract. `src/lib/wire.ts` re-exports them for the browser.
 *
 * Types only: this module imports nothing at runtime, so reading it from the
 * SPA cannot pull D1, Drizzle or Hono into the browser bundle.
 */
import type { ContributionKind, Issuer, ServiceCategory, VatRegime } from "./catalog-fields";
import type {
  CardType,
  CompletionField,
  MemberStatus,
  RenewalState,
  Ruolo,
} from "./member-fields";
import type { MemberCard } from "./member-rules";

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

export interface Service {
  id: string;
  name: string;
  category: ServiceCategory;
  description: string | null;
  /** Soft delete: an archived service can be restored, never resurrected twice. */
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Edition {
  id: string;
  serviceId: string;
  /** Optional free-text title shown next to the date. */
  title: string | null;
  startsOn: string;
  endsOn: string | null;
  location: string | null;
  issuer: Issuer | null;
  priceCents: number | null;
  notes: string | null;
  /** Soft delete: an archived edition can be restored and its history read. */
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** The service fields every view that joins one carries. */
export interface ServiceSummary {
  id: string;
  name: string;
  category: ServiceCategory;
}

/** An edition always travels with the service it belongs to. */
export interface EditionView extends Edition {
  service: ServiceSummary;
}

/** One web link on an edition; an edition has zero or many, in their own table. */
export interface EditionLink {
  id: string;
  editionId: string;
  name: string;
  description: string | null;
  url: string;
  /** Soft delete: an archived link can be restored. */
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Participation {
  id: string;
  editionId: string;
  memberId: string;
  contributionKind: ContributionKind;
  amountCents: number | null;
  vatRegime: VatRegime | null;
  vatBasis: string | null;
  cancelledAt: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

/** A registration as both the roster and the member history need to read it. */
export interface ParticipationView extends Participation {
  member: { id: string; name: string };
  edition: {
    id: string;
    startsOn: string;
    endsOn: string | null;
    location: string | null;
    issuer: Issuer | null;
    serviceId: string;
  };
  service: ServiceSummary;
}

export interface CardNumerator {
  id: string;
  /** The numerator's name: one of the card types, one active per type. */
  cardType: CardType;
  /** The number the next card of this type will get; card creation advances it. */
  nextValue: number;
  /** Soft delete: an archived numerator can be restored, never resurrected twice. */
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** One row of the activity feed, newest first. */
export interface Activity {
  id: string;
  actorLabel: string;
  source: "web" | "mcp";
  action: string;
  detail: string | null;
  createdAt: string;
}
