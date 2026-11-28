export interface Member {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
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
  listMembers(query?: string) {
    const search = query?.trim() ? `?query=${encodeURIComponent(query.trim())}` : "";
    return request<{ members: Member[] }>(`/api/members${search}`);
  },
  createMember(name: string) {
    return request<{ member: Member }>("/api/members", { method: "POST", body: JSON.stringify({ name }) });
  },
  renameMember(id: string, name: string) {
    return request<{ member: Member }>(`/api/members/${id}`, { method: "PATCH", body: JSON.stringify({ name }) });
  },
  deleteMember(id: string) {
    return request<{ member: Member }>(`/api/members/${id}`, { method: "DELETE" });
  },
  listActivity() {
    return request<{ activity: Activity[] }>("/api/audit");
  },
};

export function formatDate(value: string): string {
  return new Intl.DateTimeFormat("it-IT", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}
