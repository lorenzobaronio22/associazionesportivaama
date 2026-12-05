import type {
  ContributionKind,
  Issuer,
  ServiceCategory,
  VatRegime,
} from "@/lib/catalog-fields";
import type {
  CardTier,
  CardType,
  CompletionField,
  MemberStatus,
  RenewalState,
  Ruolo,
} from "@/lib/member-fields";
import { normalizeCents } from "../../worker/domain/member-rules";

export interface MemberCard {
  id: string;
  type: CardType;
  tier: CardTier | null;
  cardNumber: string | null;
  issuedOn: string | null;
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
  deletedAt: string | null;
  cards: MemberCard[];
  renewalState: RenewalState;
  validUntil: string | null;
  missingFields: CompletionField[];
  createdAt: string;
  updatedAt: string;
}

export interface MemberInput {
  name?: string;
  birthDate?: string | null;
  birthPlace?: string | null;
  birthProvince?: string | null;
  birthCountry?: string | null;
  email?: string | null;
  phone?: string | null;
  codiceFiscale?: string | null;
  ruolo?: Ruolo | null;
  status?: MemberStatus | null;
  whatsappGroup?: boolean | null;
  welcomeEmailSentAt?: string | null;
  joinedAt?: string | null;
  notes?: string | null;
}

export interface CardInput {
  type?: CardType;
  tier?: CardTier | null;
  cardNumber?: string | null;
  issuedOn?: string | null;
  expiresOn?: string | null;
  amountCents?: number | null;
  feeCents?: number | null;
}

export interface CardNumerator {
  id: string;
  /** The numerator's name: one of the card types, one active per type. */
  cardType: CardType;
  /** The number the next card of this type will get. */
  nextValue: number;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface NumeratorInput {
  type?: CardType;
  value?: number | string | null;
}

export interface Service {
  id: string;
  name: string;
  category: ServiceCategory;
  description: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Edition {
  id: string;
  serviceId: string;
  startsOn: string;
  endsOn: string | null;
  location: string | null;
  issuer: Issuer | null;
  priceCents: number | null;
  notes: string | null;
  /** Soft delete: an archived edition is hidden until it is restored. */
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface EditionView extends Edition {
  service: { id: string; name: string; category: ServiceCategory };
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
  service: { id: string; name: string; category: ServiceCategory };
}

export interface ServiceInput {
  name?: string;
  category?: ServiceCategory;
  description?: string | null;
}

export interface EditionInput {
  serviceId?: string;
  startsOn?: string;
  endsOn?: string | null;
  location?: string | null;
  issuer?: Issuer | null;
  priceCents?: number | null;
  notes?: string | null;
}

export interface ParticipationInput {
  memberId?: string;
  contributionKind?: ContributionKind;
  amountCents?: number | null;
  notes?: string | null;
  cancelled?: boolean;
}

export interface Activity {
  id: string;
  actorLabel: string;
  source: "web" | "mcp";
  action: string;
  detail: string | null;
  createdAt: string;
}

export class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
    this.name = "ApiError";
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
  });

  if (!response.ok) {
    const fallback = "Si è verificato un errore. Riprova.";
    const body = (await response.json().catch(() => null)) as { message?: string } | null;
    throw new ApiError(response.status, body?.message ?? fallback);
  }

  return (await response.json()) as T;
}

export const api = {
  listMembers(query?: string, includeFormer = false) {
    const params = new URLSearchParams();
    const term = query?.trim();
    if (term) params.set("query", term);
    if (includeFormer) params.set("includeFormer", "1");
    const search = params.toString();
    return request<{ members: Member[] }>(`/api/members${search ? `?${search}` : ""}`);
  },
  createMember(input: MemberInput) {
    return request<{ member: Member }>("/api/members", { method: "POST", body: JSON.stringify(input) });
  },
  updateMember(id: string, changes: MemberInput) {
    return request<{ member: Member }>(`/api/members/${id}`, { method: "PATCH", body: JSON.stringify(changes) });
  },
  /** Soft delete: the member is archived and can be restored. */
  deleteMember(id: string) {
    return request<{ member: Member }>(`/api/members/${id}`, { method: "DELETE" });
  },
  restoreMember(id: string) {
    return request<{ member: Member }>(`/api/members/${id}/restore`, { method: "POST" });
  },
  addCard(memberId: string, input: CardInput) {
    return request<{ member: Member }>(`/api/members/${memberId}/cards`, {
      method: "POST",
      body: JSON.stringify(input),
    });
  },
  updateCard(memberId: string, cardId: string, changes: CardInput) {
    return request<{ member: Member }>(`/api/members/${memberId}/cards/${cardId}`, {
      method: "PATCH",
      body: JSON.stringify(changes),
    });
  },
  deleteCard(memberId: string, cardId: string) {
    return request<{ member: Member }>(`/api/members/${memberId}/cards/${cardId}`, { method: "DELETE" });
  },
  listNumerators(includeDeleted = false) {
    return request<{ numerators: CardNumerator[] }>(
      `/api/card-numerators${includeDeleted ? "?includeDeleted=1" : ""}`,
    );
  },
  createNumerator(input: NumeratorInput) {
    return request<{ numerator: CardNumerator }>("/api/card-numerators", {
      method: "POST",
      body: JSON.stringify(input),
    });
  },
  updateNumerator(id: string, changes: NumeratorInput) {
    return request<{ numerator: CardNumerator }>(`/api/card-numerators/${id}`, {
      method: "PATCH",
      body: JSON.stringify(changes),
    });
  },
  /** Soft delete: the card type is then free for a new numerator. */
  deleteNumerator(id: string) {
    return request<{ numerator: CardNumerator }>(`/api/card-numerators/${id}`, { method: "DELETE" });
  },
  restoreNumerator(id: string) {
    return request<{ numerator: CardNumerator }>(`/api/card-numerators/${id}/restore`, {
      method: "POST",
    });
  },
  nextCardNumber(type: CardType) {
    return request<{ cardType: CardType; nextNumber: number | null; numeratorId: string | null }>(
      `/api/card-numerators/next?type=${encodeURIComponent(type)}`,
    );
  },
  listActivity() {
    return request<{ activity: Activity[] }>("/api/audit");
  },
  listServices() {
    return request<{ services: Service[] }>("/api/services");
  },
  createService(input: ServiceInput) {
    return request<{ service: Service }>("/api/services", { method: "POST", body: JSON.stringify(input) });
  },
  updateService(id: string, changes: ServiceInput) {
    return request<{ service: Service }>(`/api/services/${id}`, {
      method: "PATCH",
      body: JSON.stringify(changes),
    });
  },
  deleteService(id: string) {
    return request<{ service: Service }>(`/api/services/${id}`, { method: "DELETE" });
  },
  listEditions(params?: { serviceId?: string; upcoming?: boolean; includeDeleted?: boolean }) {
    const search = new URLSearchParams();
    if (params?.serviceId) search.set("serviceId", params.serviceId);
    if (params?.upcoming) search.set("upcoming", "1");
    if (params?.includeDeleted) search.set("includeDeleted", "1");
    const query = search.toString();
    return request<{ editions: EditionView[] }>(`/api/editions${query ? `?${query}` : ""}`);
  },
  createEdition(input: EditionInput) {
    return request<{ edition: EditionView }>("/api/editions", {
      method: "POST",
      body: JSON.stringify(input),
    });
  },
  updateEdition(id: string, changes: EditionInput) {
    return request<{ edition: EditionView }>(`/api/editions/${id}`, {
      method: "PATCH",
      body: JSON.stringify(changes),
    });
  },
  /** Archives the edition; `cancelParticipations` cancels its active registrations. */
  deleteEdition(id: string, cancelParticipations = false) {
    return request<{ edition: EditionView }>(
      `/api/editions/${id}${cancelParticipations ? "?cascade=1" : ""}`,
      { method: "DELETE" },
    );
  },
  restoreEdition(id: string) {
    return request<{ edition: EditionView }>(`/api/editions/${id}/restore`, { method: "POST" });
  },
  listEditionParticipations(editionId: string) {
    return request<{ participations: ParticipationView[] }>(
      `/api/editions/${editionId}/participations`,
    );
  },
  addParticipation(editionId: string, input: ParticipationInput) {
    return request<{ participation: ParticipationView }>(
      `/api/editions/${editionId}/participations`,
      { method: "POST", body: JSON.stringify(input) },
    );
  },
  updateParticipation(id: string, changes: ParticipationInput) {
    return request<{ participation: ParticipationView }>(`/api/participations/${id}`, {
      method: "PATCH",
      body: JSON.stringify(changes),
    });
  },
  decideParticipationVat(id: string, decision: { vatRegime?: VatRegime; vatNote?: string | null }) {
    return request<{ participation: ParticipationView }>(`/api/participations/${id}/vat`, {
      method: "POST",
      body: JSON.stringify(decision),
    });
  },
  listMemberParticipations(memberId: string) {
    return request<{ participations: ParticipationView[] }>(`/api/members/${memberId}/participations`);
  },
};

/** Timestamps (createdAt, audit rows): date and time. */
export function formatDate(value: string): string {
  return new Intl.DateTimeFormat("it-IT", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

/** Calendar dates stored as `YYYY-MM-DD` (birth date, card expiry). */
export function formatDay(value: string | null | undefined): string {
  if (!value) return "—";
  return new Intl.DateTimeFormat("it-IT", { day: "2-digit", month: "short", year: "numeric" }).format(
    new Date(`${value}T00:00:00`),
  );
}

/** Amounts are always stored in euro cents. */
export function formatEuro(cents: number | null | undefined): string {
  if (cents === null || cents === undefined) return "—";
  return new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" }).format(cents / 100);
}

/** A caught error as the message to show: the API's own, or a generic retry. */
export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : "Si è verificato un errore. Riprova.";
}

/** Cents back to the text of a euro field ("25,00"), the inverse of `readCents`. */
export function centsToInput(cents: number | null): string {
  return cents === null ? "" : (cents / 100).toFixed(2).replace(".", ",");
}

/**
 * Reads a euro field ("25,00", "25.00" or "€ 25") as integer cents, checked with
 * the rule the API applies, so the message under the input is the API's own:
 * "Importo: importo non valido.", "… importo troppo alto." and so on.
 */
export function readCents(
  text: string,
  label: string,
): { cents: number | null; error: string | null } {
  const cleaned = text.replace(/[€\s]/g, "").replace(",", ".");
  const cents = cleaned ? Math.round(Number(cleaned) * 100) : null;
  try {
    return { cents: normalizeCents(cents, label), error: null };
  } catch (error) {
    return { cents: null, error: error instanceof Error ? error.message : null };
  }
}
