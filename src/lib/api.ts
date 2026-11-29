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
  listActivity() {
    return request<{ activity: Activity[] }>("/api/audit");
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
