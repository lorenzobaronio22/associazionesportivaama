/**
 * Pure catalogue rules: input validation for services and their editions.
 *
 * Nothing here touches the database, the request or the environment, so the
 * rules are unit-testable in plain node. The Italian messages live here for the
 * same reason they do in member-rules: the SPA and the assistant show them
 * verbatim.
 */
import {
  ISSUERS,
  SERVICE_CATEGORIES,
  SERVICE_CATEGORY_LABELS,
  type Issuer,
  type ServiceCategory,
} from "./catalog-fields";
import { DomainError } from "./errors";
import { normalizeCents, normalizeDate, normalizeNotes, normalizeText } from "./member-rules";

/** A rule about the catalogue itself, not about a field of it. */
export class CatalogError extends DomainError {}

export const SERVICE_NAME_MAX = 80;
export const EDITION_LOCATION_MAX = 80;

/** True when the caller sent the key at all, `null` included. */
export function hasField<T extends object>(input: T, key: keyof T): boolean {
  return (input as Record<string, unknown>)[key as string] !== undefined;
}

export interface ServiceInput {
  name?: string | null;
  category?: string | null;
  description?: string | null;
}

export interface EditionInput {
  serviceId?: string | null;
  startsOn?: string | null;
  endsOn?: string | null;
  location?: string | null;
  issuer?: string | null;
  priceCents?: number | string | null;
  notes?: string | null;
}

export function normalizeServiceName(value: string | null | undefined): string {
  const name = normalizeText(value, SERVICE_NAME_MAX, "Nome del servizio");
  if (!name) throw new CatalogError("Il nome del servizio è obbligatorio.");
  return name;
}

export function normalizeServiceCategory(value: string | null | undefined): ServiceCategory {
  const key = value?.trim().toLowerCase();
  if (!key || !SERVICE_CATEGORIES.includes(key as ServiceCategory)) {
    throw new CatalogError(`Categoria non valida: usa ${SERVICE_CATEGORIES.join(", ")}.`);
  }
  return key as ServiceCategory;
}

export function normalizeIssuer(value: string | null | undefined): Issuer | null {
  const key = value?.trim().toLowerCase();
  if (!key) return null;
  if (!ISSUERS.includes(key as Issuer)) {
    throw new CatalogError(`Ente non valido: usa ${ISSUERS.join(", ")}.`);
  }
  return key as Issuer;
}

export function normalizeServiceDescription(value: string | null | undefined): string | null {
  return normalizeNotes(value);
}

/** Editions are dated in the future by nature, so future dates are expected. */
export function normalizeEditionDate(
  value: string | null | undefined,
  label: string,
): string | null {
  return normalizeDate(value, label, { allowFuture: true });
}

export function assertEditionOrder(startsOn: string, endsOn: string | null): void {
  if (endsOn && endsOn < startsOn) {
    throw new CatalogError("La fine dell'edizione non può precedere l'inizio.");
  }
}

export function normalizeEditionPrice(value: number | string | null | undefined): number | null {
  return normalizeCents(value, "Prezzo");
}

export function serviceLabel(name: string, category: ServiceCategory): string {
  return `${name} (${SERVICE_CATEGORY_LABELS[category]})`;
}
