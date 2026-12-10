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

/** The one request shape every mutation uses: a method and a JSON body. */
function send<T>(method: "POST" | "PATCH" | "DELETE", path: string, payload?: unknown): Promise<T> {
  return request<T>(path, {
    method,
    body: payload === undefined ? undefined : JSON.stringify(payload),
  });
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
    return send<{ member: Member }>("POST", "/api/members", input);
  },
  updateMember(id: string, changes: MemberInput) {
    return send<{ member: Member }>("PATCH", `/api/members/${id}`, changes);
  },
  /** Soft delete: the member is archived and can be restored. */
  deleteMember(id: string) {
    return send<{ member: Member }>("DELETE", `/api/members/${id}`);
  },
  restoreMember(id: string) {
    return send<{ member: Member }>("POST", `/api/members/${id}/restore`);
  },
  addCard(memberId: string, input: CardInput) {
    return send<{ member: Member }>("POST", `/api/members/${memberId}/cards`, input);
  },
  updateCard(memberId: string, cardId: string, changes: CardInput) {
    return send<{ member: Member }>("PATCH", `/api/members/${memberId}/cards/${cardId}`, changes);
  },
  deleteCard(memberId: string, cardId: string) {
    return send<{ member: Member }>("DELETE", `/api/members/${memberId}/cards/${cardId}`);
  },
  listNumerators(includeDeleted = false) {
    return request<{ numerators: CardNumerator[] }>(
      `/api/card-numerators${includeDeleted ? "?includeDeleted=1" : ""}`,
    );
  },
  createNumerator(input: NumeratorInput) {
    return send<{ numerator: CardNumerator }>("POST", "/api/card-numerators", input);
  },
  updateNumerator(id: string, changes: NumeratorInput) {
    return send<{ numerator: CardNumerator }>("PATCH", `/api/card-numerators/${id}`, changes);
  },
  /** Soft delete: the card type is then free for a new numerator. */
  deleteNumerator(id: string) {
    return send<{ numerator: CardNumerator }>("DELETE", `/api/card-numerators/${id}`);
  },
  restoreNumerator(id: string) {
    return send<{ numerator: CardNumerator }>("POST", `/api/card-numerators/${id}/restore`);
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
    return send<{ service: Service }>("POST", "/api/services", input);
  },
  updateService(id: string, changes: ServiceInput) {
    return send<{ service: Service }>("PATCH", `/api/services/${id}`, changes);
  },
  deleteService(id: string) {
    return send<{ service: Service }>("DELETE", `/api/services/${id}`);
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
    return send<{ edition: EditionView }>("POST", "/api/editions", input);
  },
  updateEdition(id: string, changes: EditionInput) {
    return send<{ edition: EditionView }>("PATCH", `/api/editions/${id}`, changes);
  },
  /** Archives the edition; `cancelParticipations` cancels its active registrations. */
  deleteEdition(id: string, cancelParticipations = false) {
    return send<{ edition: EditionView }>(
      "DELETE",
      `/api/editions/${id}${cancelParticipations ? "?cascade=1" : ""}`,
    );
  },
  restoreEdition(id: string) {
    return send<{ edition: EditionView }>("POST", `/api/editions/${id}/restore`);
  },
  listEditionParticipations(editionId: string) {
    return request<{ participations: ParticipationView[] }>(
      `/api/editions/${editionId}/participations`,
    );
  },
  addParticipation(editionId: string, input: ParticipationInput) {
    return send<{ participation: ParticipationView }>(
      "POST",
      `/api/editions/${editionId}/participations`,
      input,
    );
  },
  updateParticipation(id: string, changes: ParticipationInput) {
    return send<{ participation: ParticipationView }>("PATCH", `/api/participations/${id}`, changes);
  },
  decideParticipationVat(id: string, decision: { vatRegime?: VatRegime; vatNote?: string | null }) {
    return send<{ participation: ParticipationView }>(
      "POST",
      `/api/participations/${id}/vat`,
      decision,
    );
  },
  listMemberParticipations(memberId: string) {
    return request<{ participations: ParticipationView[] }>(`/api/members/${memberId}/participations`);
  },
};
