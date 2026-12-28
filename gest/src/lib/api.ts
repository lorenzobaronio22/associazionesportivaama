import type {
  ContributionKind,
  Issuer,
  ServiceCategory,
  VatRegime,
} from "@/lib/catalog-fields";
import { GENERIC_ERROR } from "@/lib/format";
import { API_ORIGIN } from "@/lib/api-origin";
import type { CardTier, CardType, MemberStatus, Ruolo } from "@/lib/member-fields";
import type { MemberCard } from "@/lib/member-rules";
import type {
  Activity,
  CardNumerator,
  Edition,
  EditionLink,
  EditionView,
  Member,
  Participation,
  ParticipationView,
  Service,
} from "@/lib/wire";

// Declared once, next to the renewal rule: the SPA and the server share it.
export type { MemberCard };

/**
 * The response shapes are declared once in the domain layer; they are
 * re-exported here so a page imports the calls and their types together. The
 * `Input` shapes below are this side's request bodies, not the wire contract.
 */
export type {
  Activity,
  CardNumerator,
  Edition,
  EditionLink,
  EditionView,
  Member,
  Participation,
  ParticipationView,
  Service,
};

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

export interface NumeratorInput {
  type?: CardType;
  value?: number | string | null;
}

export interface ServiceInput {
  name?: string;
  category?: ServiceCategory;
  description?: string | null;
}

export interface EditionInput {
  serviceId?: string;
  title?: string | null;
  startsOn?: string;
  endsOn?: string | null;
  location?: string | null;
  issuer?: Issuer | null;
  priceCents?: number | null;
  notes?: string | null;
}

export interface EditionLinkInput {
  name?: string;
  description?: string | null;
  url?: string;
}

export interface ParticipationInput {
  memberId?: string;
  contributionKind?: ContributionKind;
  amountCents?: number | null;
  notes?: string | null;
  cancelled?: boolean;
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
  const response = await fetch(`${API_ORIGIN}${path}`, {
    ...init,
    credentials: "include",
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
  });

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { message?: string } | null;
    throw new ApiError(response.status, body?.message ?? GENERIC_ERROR);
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

/** A path with the query parameters that are set, and no `?` when none is. */
function withQuery(path: string, params: Record<string, string | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value) search.set(key, value);
  }
  const query = search.toString();
  return query ? `${path}?${query}` : path;
}

export const api = {
  getConfig() {
    return request<{ appUrl: string }>("/api/config");
  },
  listMembers(query?: string, includeFormer = false) {
    const term = query?.trim();
    return request<{ members: Member[] }>(
      withQuery("/api/members", {
        query: term,
        includeFormer: includeFormer ? "1" : undefined,
      }),
    );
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
      withQuery("/api/card-numerators", {
        includeDeleted: includeDeleted ? "1" : undefined,
      }),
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
      withQuery("/api/card-numerators/next", { type }),
    );
  },
  listActivity() {
    return request<{ activity: Activity[] }>("/api/audit");
  },
  listServices(includeDeleted = false) {
    return request<{ services: Service[] }>(
      withQuery("/api/services", { includeDeleted: includeDeleted ? "1" : undefined }),
    );
  },
  createService(input: ServiceInput) {
    return send<{ service: Service }>("POST", "/api/services", input);
  },
  updateService(id: string, changes: ServiceInput) {
    return send<{ service: Service }>("PATCH", `/api/services/${id}`, changes);
  },
  /** Soft delete: the service is archived and can be restored. */
  deleteService(id: string) {
    return send<{ service: Service }>("DELETE", `/api/services/${id}`);
  },
  restoreService(id: string) {
    return send<{ service: Service }>("POST", `/api/services/${id}/restore`);
  },
  listEditions(params?: { serviceId?: string; upcoming?: boolean; includeDeleted?: boolean }) {
    return request<{ editions: EditionView[] }>(
      withQuery("/api/editions", {
        serviceId: params?.serviceId,
        upcoming: params?.upcoming ? "1" : undefined,
        includeDeleted: params?.includeDeleted ? "1" : undefined,
      }),
    );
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
      withQuery(`/api/editions/${id}`, { cascade: cancelParticipations ? "1" : undefined }),
    );
  },
  restoreEdition(id: string) {
    return send<{ edition: EditionView }>("POST", `/api/editions/${id}/restore`);
  },
  listEditionLinks(editionId: string, includeDeleted = false) {
    return request<{ links: EditionLink[] }>(
      withQuery(`/api/editions/${editionId}/links`, {
        includeDeleted: includeDeleted ? "1" : undefined,
      }),
    );
  },
  createEditionLink(editionId: string, input: EditionLinkInput) {
    return send<{ link: EditionLink }>("POST", `/api/editions/${editionId}/links`, input);
  },
  updateEditionLink(id: string, changes: EditionLinkInput) {
    return send<{ link: EditionLink }>("PATCH", `/api/links/${id}`, changes);
  },
  /** Soft delete: the link is archived and can be restored. */
  deleteEditionLink(id: string) {
    return send<{ link: EditionLink }>("DELETE", `/api/links/${id}`);
  },
  restoreEditionLink(id: string) {
    return send<{ link: EditionLink }>("POST", `/api/links/${id}/restore`);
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
