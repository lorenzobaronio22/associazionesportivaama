import { and, eq, isNull, sql, type SQL } from "drizzle-orm";
import type { AppDb } from "../db";
import { editions, participations, services } from "../db/schema";
import type { ServiceCategory } from "./catalog-fields";
import { orNotFound } from "./errors";
import { isoDateTime } from "./member-rules";
import type { Edition, EditionView, Service } from "./wire";

export const SERVICE_NOT_FOUND = "Servizio non trovato.";
export const EDITION_NOT_FOUND = "Edizione non trovata.";

export type { Edition, EditionView, Service };

export function toService(row: typeof services.$inferSelect): Service {
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    description: row.description,
    deletedAt: row.deletedAt ? isoDateTime(row.deletedAt) : null,
    createdAt: isoDateTime(row.createdAt),
    updatedAt: isoDateTime(row.updatedAt),
  };
}

function toEdition(row: typeof editions.$inferSelect): Edition {
  return {
    id: row.id,
    serviceId: row.serviceId,
    title: row.title,
    startsOn: row.startsOn,
    endsOn: row.endsOn,
    location: row.location,
    issuer: row.issuer,
    priceCents: row.priceCents,
    notes: row.notes,
    deletedAt: row.deletedAt ? isoDateTime(row.deletedAt) : null,
    createdAt: isoDateTime(row.createdAt),
    updatedAt: isoDateTime(row.updatedAt),
  };
}

/** An edition row joined to its service, the shape every catalogue read returns. */
export type EditionRow = {
  edition: typeof editions.$inferSelect;
  serviceName: string;
  serviceCategory: ServiceCategory;
};

/** The columns of an edition read: the row and the service it belongs to. */
export const editionSelection = {
  edition: editions,
  serviceName: services.name,
  serviceCategory: services.category,
};

export function toEditionView(row: EditionRow): EditionView {
  return {
    ...toEdition(row.edition),
    service: {
      id: row.edition.serviceId,
      name: row.serviceName,
      category: row.serviceCategory,
    },
  };
}

export async function readService(db: AppDb, id: string): Promise<Service | null> {
  const [row] = await db.select().from(services).where(eq(services.id, id)).limit(1);
  return row ? toService(row) : null;
}

export function readServiceOrThrow(db: AppDb, id: string): Promise<Service> {
  return orNotFound(readService(db, id), SERVICE_NOT_FOUND);
}

export async function readEdition(db: AppDb, id: string): Promise<EditionView | null> {
  const [row] = await db
    .select(editionSelection)
    .from(editions)
    .innerJoin(services, eq(editions.serviceId, services.id))
    .where(eq(editions.id, id))
    .limit(1);
  return row ? toEditionView(row) : null;
}

export function readEditionOrThrow(db: AppDb, id: string): Promise<EditionView> {
  return orNotFound(readEdition(db, id), EDITION_NOT_FOUND);
}

/** One row count, read from the query that produced it. */
async function countRows(query: Promise<{ count: number }[]>): Promise<number> {
  const [row] = await query;
  return Number(row.count);
}

/**
 * Editions of one service still in the catalogue. Archived editions are
 * history, so they do not keep the service in the catalogue.
 */
export async function countEditions(db: AppDb, serviceId: string): Promise<number> {
  return countRows(
    db
      .select({ count: sql<number>`count(*)` })
      .from(editions)
      .where(and(eq(editions.serviceId, serviceId), isNull(editions.deletedAt))),
  );
}

export async function countParticipations(
  db: AppDb,
  editionId: string,
  options?: { activeOnly?: boolean },
): Promise<number> {
  const conditions: SQL[] = [eq(participations.editionId, editionId)];
  if (options?.activeOnly) conditions.push(isNull(participations.cancelledAt));

  return countRows(
    db
      .select({ count: sql<number>`count(*)` })
      .from(participations)
      .where(and(...conditions)),
  );
}
