import { asc, eq } from "drizzle-orm";
import type { AppDb } from "../db";
import { services } from "../db/schema";
import { recordAudit, type Actor } from "./audit";
import { SERVICE_CATEGORY_LABELS } from "./catalog-fields";
import {
  countEditions,
  readService,
  readServiceOrThrow,
  SERVICE_NOT_FOUND,
  toService,
  type Service,
} from "./catalog-records";
import {
  CatalogError,
  normalizeServiceCategory,
  normalizeServiceDescription,
  normalizeServiceName,
  serviceLabel,
  type ServiceInput,
} from "./catalog-rules";
import { editionStore } from "./editions";
import { NotFoundError } from "./errors";
import { diffRecorder, formatChanges, hasField, type FieldChange } from "./member-rules";

export { EDITION_NOT_FOUND, SERVICE_NOT_FOUND } from "./catalog-records";
export type { Edition, EditionView, Service } from "./catalog-records";

/**
 * The write path for catalogue services. An edition only exists inside a
 * service, so deleting a service that still has one is refused here.
 */
export function serviceStore(db: AppDb) {
  return {
    async listServices(): Promise<Service[]> {
      const rows = await db.select().from(services).orderBy(asc(services.category), asc(services.name));
      return rows.map(toService);
    },

    getService: (id: string) => readService(db, id),

    async createService(input: ServiceInput, actor: Actor): Promise<Service> {
      const name = normalizeServiceName(input.name);
      const category = normalizeServiceCategory(input.category);
      const description = normalizeServiceDescription(input.description);

      const now = new Date();
      const id = crypto.randomUUID();
      await db.insert(services).values({ id, name, category, description, createdAt: now, updatedAt: now });
      await recordAudit(db, actor, "services.create", null, `Creato: ${serviceLabel(name, category)}`);

      return readServiceOrThrow(db, id);
    },

    async updateService(id: string, input: ServiceInput, actor: Actor): Promise<Service> {
      const existing = await readService(db, id);
      if (!existing) throw new NotFoundError(SERVICE_NOT_FOUND);

      const patch: Partial<typeof services.$inferInsert> = {};
      const changes: FieldChange[] = [];
      const diff = diffRecorder(changes);

      if (hasField(input, "name")) {
        const name = normalizeServiceName(input.name);
        diff("Nome", existing.name, name);
        patch.name = name;
      }

      if (hasField(input, "category")) {
        const category = normalizeServiceCategory(input.category);
        diff(
          "Categoria",
          SERVICE_CATEGORY_LABELS[existing.category],
          SERVICE_CATEGORY_LABELS[category],
        );
        patch.category = category;
      }

      if (hasField(input, "description")) {
        const description = normalizeServiceDescription(input.description);
        diff("Descrizione", existing.description, description);
        patch.description = description;
      }

      if (changes.length === 0) return existing;

      patch.updatedAt = new Date();
      await db.update(services).set(patch).where(eq(services.id, id));
      await recordAudit(db, actor, "services.update", null, `${existing.name}: ${formatChanges(changes)}`);

      return readServiceOrThrow(db, id);
    },

    /** A service that already has editions stays: deleting it would orphan them. */
    async removeService(id: string, actor: Actor): Promise<Service> {
      const existing = await readService(db, id);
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
  };
}

/**
 * The catalogue is one aggregate made of two halves: services and their dated
 * editions. Callers get both behind the same store, as before the split.
 */
export function catalogStore(db: AppDb) {
  return { ...serviceStore(db), ...editionStore(db) };
}

export type CatalogStore = ReturnType<typeof catalogStore>;
