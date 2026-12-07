import { and, asc, eq, gte, isNull, sql, type SQL } from "drizzle-orm";
import type { AppDb } from "../db";
import { editions, participations, services } from "../db/schema";
import { recordAudit, type Actor } from "./audit";
import {
  ISSUER_LABELS,
  SERVICE_CATEGORY_LABELS,
  type Issuer,
  type ServiceCategory,
} from "./catalog-fields";
import {
  CatalogError,
  assertEditionArchived,
  assertEditionDeletable,
  assertEditionEditable,
  assertEditionOrder,
  normalizeEditionDate,
  normalizeEditionLocation,
  normalizeEditionPrice,
  normalizeIssuer,
  normalizeServiceCategory,
  normalizeServiceDescription,
  normalizeServiceName,
  serviceLabel,
  type EditionInput,
  type ServiceInput,
} from "./catalog-rules";
import { NotFoundError } from "./errors";
import {
  formatChanges,
  formatEuro,
  formatItDate,
  hasField,
  todayIso,
  type FieldChange,
} from "./member-rules";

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

function toService(row: typeof services.$inferSelect): Service {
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

async function countEditions(db: AppDb, serviceId: string): Promise<number> {
  const [row] = await db
    .select({ count: sql<number>`count(*)` })
    .from(editions)
    .where(eq(editions.serviceId, serviceId));
  return Number(row.count);
}

async function countParticipations(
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

/**
 * The write path for the catalogue. Services and their editions are one
 * aggregate: an edition only exists inside a service, and the invariants that
 * protect past registrations (never move an edition with participants, never
 * delete a service that still has editions) live here.
 */
export function catalogStore(db: AppDb) {
  const readService = async (id: string): Promise<Service | null> => {
    const [row] = await db.select().from(services).where(eq(services.id, id)).limit(1);
    return row ? toService(row) : null;
  };

  const readEdition = async (id: string): Promise<EditionView | null> => {
    const [row] = await db
      .select({ edition: editions, serviceName: services.name, serviceCategory: services.category })
      .from(editions)
      .innerJoin(services, eq(editions.serviceId, services.id))
      .where(eq(editions.id, id))
      .limit(1);
    if (!row) return null;
    return {
      ...toEdition(row.edition),
      service: { id: row.edition.serviceId, name: row.serviceName, category: row.serviceCategory },
    };
  };

  return {
    async listServices(): Promise<Service[]> {
      const rows = await db.select().from(services).orderBy(asc(services.category), asc(services.name));
      return rows.map(toService);
    },

    getService: readService,

    async createService(input: ServiceInput, actor: Actor): Promise<Service> {
      const name = normalizeServiceName(input.name);
      const category = normalizeServiceCategory(input.category);
      const description = normalizeServiceDescription(input.description);

      const now = new Date();
      const id = crypto.randomUUID();
      await db.insert(services).values({ id, name, category, description, createdAt: now, updatedAt: now });
      await recordAudit(db, actor, "services.create", null, `Creato: ${serviceLabel(name, category)}`);

      const created = await readService(id);
      if (!created) throw new NotFoundError(SERVICE_NOT_FOUND);
      return created;
    },

    async updateService(id: string, input: ServiceInput, actor: Actor): Promise<Service> {
      const existing = await readService(id);
      if (!existing) throw new NotFoundError(SERVICE_NOT_FOUND);

      const patch: Partial<typeof services.$inferInsert> = {};
      const changes: FieldChange[] = [];

      if (hasField(input, "name")) {
        const name = normalizeServiceName(input.name);
        if (name !== existing.name) changes.push({ label: "Nome", before: existing.name, after: name });
        patch.name = name;
      }

      if (hasField(input, "category")) {
        const category = normalizeServiceCategory(input.category);
        if (category !== existing.category) {
          changes.push({
            label: "Categoria",
            before: SERVICE_CATEGORY_LABELS[existing.category],
            after: SERVICE_CATEGORY_LABELS[category],
          });
        }
        patch.category = category;
      }

      if (hasField(input, "description")) {
        const description = normalizeServiceDescription(input.description);
        if ((existing.description ?? "") !== (description ?? "")) {
          changes.push({ label: "Descrizione", before: existing.description, after: description });
        }
        patch.description = description;
      }

      if (changes.length === 0) return existing;

      patch.updatedAt = new Date();
      await db.update(services).set(patch).where(eq(services.id, id));
      await recordAudit(db, actor, "services.update", null, `${existing.name}: ${formatChanges(changes)}`);

      const updated = await readService(id);
      if (!updated) throw new NotFoundError(SERVICE_NOT_FOUND);
      return updated;
    },

    /** A service that already has editions stays: deleting it would orphan them. */
    async removeService(id: string, actor: Actor): Promise<Service> {
      const existing = await readService(id);
      if (!existing) throw new NotFoundError(SERVICE_NOT_FOUND);

      if ((await countEditions(db, id)) > 0) {
        throw new CatalogError(
          "Il servizio ha edizioni registrate: elimina prima le edizioni o lascialo nel catalogo.",
        );
      }

      await db.delete(services).where(eq(services.id, id));
      await recordAudit(
        db,
        actor,
        "services.delete",
        null,
        `Eliminato: ${serviceLabel(existing.name, existing.category)}`,
      );
      return existing;
    },

    async listEditions(options?: {
      serviceId?: string;
      upcoming?: boolean;
      includeDeleted?: boolean;
    }): Promise<EditionView[]> {
      const conditions: SQL[] = [];
      if (options?.serviceId) conditions.push(eq(editions.serviceId, options.serviceId));
      if (options?.upcoming) conditions.push(gte(editions.startsOn, todayIso()));
      // Archived editions leave the catalogue until they are restored.
      if (!options?.includeDeleted) conditions.push(isNull(editions.deletedAt));

      const rows = await db
        .select({ edition: editions, serviceName: services.name, serviceCategory: services.category })
        .from(editions)
        .innerJoin(services, eq(editions.serviceId, services.id))
        .where(and(...conditions))
        .orderBy(asc(editions.startsOn), asc(editions.id));

      return rows.map((row) => ({
        ...toEdition(row.edition),
        service: { id: row.edition.serviceId, name: row.serviceName, category: row.serviceCategory },
      }));
    },

    getEdition: readEdition,

    async createEdition(input: EditionInput, actor: Actor): Promise<EditionView> {
      const serviceId = input.serviceId?.trim();
      if (!serviceId) throw new CatalogError("Indica il servizio dell'edizione.");
      const service = await readService(serviceId);
      if (!service) throw new NotFoundError(SERVICE_NOT_FOUND);

      const startsOn = normalizeEditionDate(input.startsOn, "Data dell'edizione");
      if (!startsOn) throw new CatalogError("Indica la data dell'edizione.");
      const endsOn = normalizeEditionDate(input.endsOn, "Fine dell'edizione");
      assertEditionOrder(startsOn, endsOn);

      const location = normalizeEditionLocation(input.location);
      const issuer = normalizeIssuer(input.issuer);
      const priceCents = normalizeEditionPrice(input.priceCents);
      const notes = normalizeServiceDescription(input.notes);

      const now = new Date();
      const id = crypto.randomUUID();
      await db.insert(editions).values({
        id,
        serviceId,
        startsOn,
        endsOn,
        location,
        issuer,
        priceCents,
        notes,
        createdAt: now,
        updatedAt: now,
      });
      await recordAudit(
        db,
        actor,
        "editions.create",
        null,
        `Creata: ${service.name} del ${formatItDate(startsOn)}${location ? ` — ${location}` : ""}`,
      );

      const created = await readEdition(id);
      if (!created) throw new NotFoundError(EDITION_NOT_FOUND);
      return created;
    },

    async updateEdition(id: string, input: EditionInput, actor: Actor): Promise<EditionView> {
      const existing = await readEdition(id);
      if (!existing) throw new NotFoundError(EDITION_NOT_FOUND);
      assertEditionEditable(existing.deletedAt);

      const patch: Partial<typeof editions.$inferInsert> = {};
      const changes: FieldChange[] = [];
      const diff = (label: string, before: string | null, after: string | null) => {
        if ((before ?? "") !== (after ?? "")) changes.push({ label, before, after });
      };

      if (hasField(input, "serviceId")) {
        const serviceId = input.serviceId?.trim();
        if (!serviceId) throw new CatalogError("Indica il servizio dell'edizione.");
        if (serviceId !== existing.serviceId) {
          if ((await countParticipations(db, id)) > 0) {
            throw new CatalogError("L'edizione ha iscrizioni: non puoi cambiare servizio.");
          }
          const service = await readService(serviceId);
          if (!service) throw new NotFoundError(SERVICE_NOT_FOUND);
          diff("Servizio", existing.service.name, service.name);
          patch.serviceId = serviceId;
        }
      }

      const startsOn = hasField(input, "startsOn")
        ? normalizeEditionDate(input.startsOn, "Data dell'edizione")
        : existing.startsOn;
      if (!startsOn) throw new CatalogError("Indica la data dell'edizione.");

      const endsOn = hasField(input, "endsOn")
        ? normalizeEditionDate(input.endsOn, "Fine dell'edizione")
        : existing.endsOn;
      assertEditionOrder(startsOn, endsOn);

      diff("Inizio", existing.startsOn, startsOn);
      diff("Fine", existing.endsOn, endsOn);
      patch.startsOn = startsOn;
      patch.endsOn = endsOn;

      if (hasField(input, "location")) {
        const location = normalizeEditionLocation(input.location);
        diff("Luogo", existing.location, location);
        patch.location = location;
      }

      if (hasField(input, "issuer")) {
        const issuer = normalizeIssuer(input.issuer);
        diff(
          "Ente",
          existing.issuer ? ISSUER_LABELS[existing.issuer] : null,
          issuer ? ISSUER_LABELS[issuer] : null,
        );
        patch.issuer = issuer;
      }

      if (hasField(input, "priceCents")) {
        const priceCents = normalizeEditionPrice(input.priceCents);
        diff("Prezzo", formatEuro(existing.priceCents), formatEuro(priceCents));
        patch.priceCents = priceCents;
      }

      if (hasField(input, "notes")) {
        const notes = normalizeServiceDescription(input.notes);
        diff("Note", existing.notes, notes);
        patch.notes = notes;
      }

      if (changes.length === 0) return existing;

      patch.updatedAt = new Date();
      await db.update(editions).set(patch).where(eq(editions.id, id));
      await recordAudit(
        db,
        actor,
        "editions.update",
        null,
        `${existing.service.name} del ${formatItDate(existing.startsOn)}: ${formatChanges(changes)}`,
      );

      const updated = await readEdition(id);
      if (!updated) throw new NotFoundError(EDITION_NOT_FOUND);
      return updated;
    },

    /**
     * An edition is archived, never removed: its roster and history stay
     * readable and a restore brings it back. With active registrations the
     * caller must confirm once more; the same call then cancels them first.
     */
    async removeEdition(
      id: string,
      actor: Actor,
      options?: { cancelParticipations?: boolean },
    ): Promise<EditionView> {
      const existing = await readEdition(id);
      if (!existing) throw new NotFoundError(EDITION_NOT_FOUND);
      if (existing.deletedAt) return existing;

      const active = await countParticipations(db, id, { activeOnly: true });
      assertEditionDeletable(active, options?.cancelParticipations === true);

      const now = new Date();
      if (active > 0) {
        await db
          .update(participations)
          .set({ cancelledAt: now, updatedAt: now })
          .where(and(eq(participations.editionId, id), isNull(participations.cancelledAt)));
      }
      await db
        .update(editions)
        .set({ deletedAt: now, updatedAt: now })
        .where(eq(editions.id, id));

      const label = `${existing.service.name} del ${formatItDate(existing.startsOn)}`;
      await recordAudit(
        db,
        actor,
        "editions.delete",
        null,
        active > 0
          ? `Archiviata: ${label} — annullate ${active} iscrizioni`
          : `Archiviata: ${label}`,
      );
      const updated = await readEdition(id);
      if (!updated) throw new NotFoundError(EDITION_NOT_FOUND);
      return updated;
    },

    async restoreEdition(id: string, actor: Actor): Promise<EditionView> {
      const existing = await readEdition(id);
      if (!existing) throw new NotFoundError(EDITION_NOT_FOUND);
      assertEditionArchived(existing.deletedAt);

      await db
        .update(editions)
        .set({ deletedAt: null, updatedAt: new Date() })
        .where(eq(editions.id, id));
      await recordAudit(
        db,
        actor,
        "editions.restore",
        null,
        `Ripristinata: ${existing.service.name} del ${formatItDate(existing.startsOn)}`,
      );
      const updated = await readEdition(id);
      if (!updated) throw new NotFoundError(EDITION_NOT_FOUND);
      return updated;
    },
  };
}

export type CatalogStore = ReturnType<typeof catalogStore>;
