import { and, eq, isNull, sql, type SQL } from "drizzle-orm";
import type { AppDb } from "../db";
import { editions, participations, services } from "../db/schema";
import type { Issuer, ServiceCategory } from "./catalog-fields";
import { NotFoundError } from "./errors";

export const SERVICE_NOT_FOUND = "Servizio non trovato.";
export const EDITION_NOT_FOUND = "Edizione non trovata.";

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
  /** Soft delete: an archived edition can be restored and its history read. */
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** An edition always travels with the service it belongs to. */
export interface EditionView extends Edition {
  service: { id: string; name: string; category: ServiceCategory };
}

export function toService(row: typeof services.$inferSelect): Service {
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    description: row.description,
    createdAt: new Date(row.createdAt).toISOString(),
    updatedAt: new Date(row.updatedAt).toISOString(),
  };
}

function toEdition(row: typeof editions.$inferSelect): Edition {
  return {
    id: row.id,
    serviceId: row.serviceId,
    startsOn: row.startsOn,
    endsOn: row.endsOn,
    location: row.location,
    issuer: row.issuer,
    priceCents: row.priceCents,
    notes: row.notes,
    deletedAt: row.deletedAt ? new Date(row.deletedAt).toISOString() : null,
    createdAt: new Date(row.createdAt).toISOString(),
    updatedAt: new Date(row.updatedAt).toISOString(),
  };
}

/** An edition row joined to its service, the shape every catalogue read returns. */
export type EditionRow = {
  edition: typeof editions.$inferSelect;
  serviceName: string;
  serviceCategory: ServiceCategory;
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

export async function readServiceOrThrow(db: AppDb, id: string): Promise<Service> {
  const service = await readService(db, id);
  if (!service) throw new NotFoundError(SERVICE_NOT_FOUND);
  return service;
}

export async function readEdition(db: AppDb, id: string): Promise<EditionView | null> {
  const [row] = await db
    .select({ edition: editions, serviceName: services.name, serviceCategory: services.category })
    .from(editions)
    .innerJoin(services, eq(editions.serviceId, services.id))
    .where(eq(editions.id, id))
    .limit(1);
  return row ? toEditionView(row) : null;
}

export async function readEditionOrThrow(db: AppDb, id: string): Promise<EditionView> {
  const edition = await readEdition(db, id);
  if (!edition) throw new NotFoundError(EDITION_NOT_FOUND);
  return edition;
}

export async function countEditions(db: AppDb, serviceId: string): Promise<number> {
  const [row] = await db
    .select({ count: sql<number>`count(*)` })
    .from(editions)
    .where(eq(editions.serviceId, serviceId));
  return Number(row.count);
}

export async function countParticipations(
  db: AppDb,
  editionId: string,
  options?: { activeOnly?: boolean },
): Promise<number> {
  const conditions: SQL[] = [eq(participations.editionId, editionId)];
  if (options?.activeOnly) conditions.push(isNull(participations.cancelledAt));

  const [row] = await db
    .select({ count: sql<number>`count(*)` })
    .from(participations)
    .where(and(...conditions));
  return Number(row.count);
}
