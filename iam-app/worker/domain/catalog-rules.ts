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
import { choiceOf, formatItDate, normalizeCents, normalizeDate, normalizeText } from "./member-rules";

/** A rule about the catalogue itself, not about a field of it. */
export class CatalogError extends DomainError {}

export const SERVICE_NAME_MAX = 80;
export const EDITION_TITLE_MAX = 80;
export const EDITION_LOCATION_MAX = 80;

export interface ServiceInput {
  name?: string | null;
  category?: string | null;
  description?: string | null;
}

export interface EditionInput {
  serviceId?: string | null;
  title?: string | null;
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
  const category = choiceOf(SERVICE_CATEGORIES, value);
  if (!category) {
    throw new CatalogError(`Categoria non valida: usa ${SERVICE_CATEGORIES.join(", ")}.`);
  }
  return category;
}

export function normalizeIssuer(value: string | null | undefined): Issuer | null {
  if (!value?.trim()) return null;
  const issuer = choiceOf(ISSUERS, value);
  if (!issuer) throw new CatalogError(`Ente non valido: usa ${ISSUERS.join(", ")}.`);
  return issuer;
}

/** The optional title is plain text like the service name, but may be absent. */
export function normalizeEditionTitle(value: string | null | undefined): string | null {
  return normalizeText(value, EDITION_TITLE_MAX, "Titolo");
}

/** A location is a short label, not free-form notes: it keeps its own limit. */
export function normalizeEditionLocation(value: string | null | undefined): string | null {
  return normalizeText(value, EDITION_LOCATION_MAX, "Luogo");
}

/** Editions are dated in the future by nature, so future dates are expected. */
export function normalizeEditionDate(
  value: string | null | undefined,
  label: string,
): string | null {
  return normalizeDate(value, label, { allowFuture: true });
}

export const EDITION_DATE_REQUIRED = "Indica la data dell'edizione.";

/** The edition's first day: required, normalized like the API stores it. */
export function normalizeEditionStart(value: string | null | undefined): string {
  const startsOn = normalizeEditionDate(value, "Data dell'edizione");
  if (!startsOn) throw new CatalogError(EDITION_DATE_REQUIRED);
  return startsOn;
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

/** How an edition is named in audit lines: its service and its first day. */
export function editionLabel(serviceName: string, startsOn: string): string {
  return `${serviceName} del ${formatItDate(startsOn)}`;
}

export const SERVICE_ARCHIVED = "Il servizio è archiviato: ripristinalo prima di modificarlo.";
export const SERVICE_NOT_ARCHIVED = "Il servizio non è archiviato.";
export const SERVICE_HAS_ACTIVE_EDITIONS =
  "Il servizio ha edizioni non archiviate: archivia o elimina prima quelle.";

export const EDITION_ARCHIVED = "L'edizione è archiviata: ripristinala prima di modificarla.";
export const EDITION_NOT_ARCHIVED = "L'edizione non è archiviata.";
export const EDITION_HAS_ACTIVE_PARTICIPATIONS =
  "L'edizione ha iscrizioni attive: conferma per annullarle ed eliminarla.";

/** An archived edition is read-only until it is restored. */
export function assertEditionEditable(deletedAt: string | null): void {
  if (deletedAt) throw new CatalogError(EDITION_ARCHIVED);
}

/** An archived service is read-only until it is restored, as for editions. */
export function assertServiceEditable(deletedAt: string | null): void {
  if (deletedAt) throw new CatalogError(SERVICE_ARCHIVED);
}

/** Restoring only makes sense for an archived service. */
export function assertServiceArchived(deletedAt: string | null): void {
  if (!deletedAt) throw new CatalogError(SERVICE_NOT_ARCHIVED);
}

/**
 * Deleting is an archive, never a row removal, and it may cancel the active
 * registrations: with at least one of those the caller has to confirm, so the
 * same request without the confirmation is refused.
 */
export function assertEditionDeletable(activeParticipations: number, confirmed: boolean): void {
  if (activeParticipations > 0 && !confirmed) {
    throw new CatalogError(EDITION_HAS_ACTIVE_PARTICIPATIONS);
  }
}

/** Restoring only makes sense for an archived edition, as for members. */
export function assertEditionArchived(deletedAt: string | null): void {
  if (!deletedAt) throw new CatalogError(EDITION_NOT_ARCHIVED);
}
