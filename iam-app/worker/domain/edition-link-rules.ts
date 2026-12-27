/**
 * Pure rules for the web links attached to an edition: validation and the
 * archive flags. Nothing here touches the database, so the rules are shared
 * with the SPA through `src/lib/edition-link-rules.ts` and unit-testable in
 * plain node.
 */
import { DomainError } from "./errors";
import { normalizeText } from "./member-rules";

/** A rule about an edition link itself, not about a field of it. */
export class EditionLinkError extends DomainError {}

export const LINK_NAME_MAX = 80;
export const LINK_DESCRIPTION_MAX = 500;
export const LINK_URL_MAX = 2048;

export interface EditionLinkInput {
  name?: string | null;
  description?: string | null;
  url?: string | null;
}

export function normalizeLinkName(value: string | null | undefined): string {
  const name = normalizeText(value, LINK_NAME_MAX, "Nome del link");
  if (!name) throw new EditionLinkError("Il nome del link è obbligatorio.");
  return name;
}

export function normalizeLinkDescription(value: string | null | undefined): string | null {
  return normalizeText(value, LINK_DESCRIPTION_MAX, "Descrizione del link");
}

/**
 * A link must be a real web address: http or https, with a host. The stored
 * value is the trimmed text the caller sent, so a working URL is never
 * rewritten behind their back.
 */
export function normalizeLinkUrl(value: string | null | undefined): string {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw) throw new EditionLinkError("L'URL del link è obbligatorio.");
  if (raw.length > LINK_URL_MAX) {
    throw new EditionLinkError(`URL del link: massimo ${LINK_URL_MAX} caratteri.`);
  }
  let parsed: URL | null = null;
  try {
    parsed = new URL(raw);
  } catch {
    // Handled below with the same message as a non-http(s) URL.
  }
  if (!parsed || (parsed.protocol !== "http:" && parsed.protocol !== "https:") || !parsed.hostname) {
    throw new EditionLinkError("URL del link non valido: usa un indirizzo http o https.");
  }
  return raw;
}

export const LINK_ARCHIVED = "Il link è archiviato: ripristinalo prima di modificarlo.";
export const LINK_NOT_ARCHIVED = "Il link non è archiviato.";

/** An archived link is read-only until it is restored. */
export function assertLinkEditable(deletedAt: string | null): void {
  if (deletedAt) throw new EditionLinkError(LINK_ARCHIVED);
}

/** Restoring only makes sense for an archived link. */
export function assertLinkArchived(deletedAt: string | null): void {
  if (!deletedAt) throw new EditionLinkError(LINK_NOT_ARCHIVED);
}
