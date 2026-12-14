import { asc, eq, isNull } from "drizzle-orm";
import type { AppDb } from "../db";
import { services } from "../db/schema";
import { recordAudit, type Actor } from "./audit";
import { SERVICE_CATEGORY_LABELS } from "./catalog-fields";
import {
  countEditions,
  readService,
  readServiceOrThrow,
  toService,
  type Service,
} from "./catalog-records";
import {
  CatalogError,
  assertServiceArchived,
  assertServiceEditable,
  normalizeServiceCategory,
  normalizeServiceDescription,
  normalizeServiceName,
  SERVICE_HAS_ACTIVE_EDITIONS,
  serviceLabel,
  type ServiceInput,
} from "./catalog-rules";
import { editionStore } from "./editions";
import { diffRecorder, formatChanges, hasField, type FieldChange } from "./member-rules";

/**
 * The write path for catalogue services. A service is archived, never removed,
 * so its editions stay readable; it can be archived only once none of them is
 * still in the catalogue, and it can be restored later.
 */
export function serviceStore(db: AppDb) {
  return {
    /** Active services; archived ones only when the UI asks to recover them. */
    async listServices(options?: { includeDeleted?: boolean }): Promise<Service[]> {
      const rows = await db
        .select()
        .from(services)
        .where(options?.includeDeleted ? undefined : isNull(services.deletedAt))
        .orderBy(asc(services.category), asc(services.name));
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
      const existing = await readServiceOrThrow(db, id);
      assertServiceEditable(existing.deletedAt);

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

    /**
     * Soft delete, as for members, editions and numerators. An edition still in
     * the catalogue keeps its service in place; archived editions do not.
     */
    async removeService(id: string, actor: Actor): Promise<Service> {
      const existing = await readServiceOrThrow(db, id);
      if (existing.deletedAt) return existing;

      if ((await countEditions(db, id)) > 0) {
        throw new CatalogError(SERVICE_HAS_ACTIVE_EDITIONS);
      }

      const now = new Date();
      await db
        .update(services)
        .set({ deletedAt: now, updatedAt: now })
        .where(eq(services.id, id));
      await recordAudit(
        db,
        actor,
        "services.delete",
        null,
        `Archiviato: ${serviceLabel(existing.name, existing.category)}`,
      );
      return readServiceOrThrow(db, id);
    },

    async restoreService(id: string, actor: Actor): Promise<Service> {
      const existing = await readServiceOrThrow(db, id);
      assertServiceArchived(existing.deletedAt);

      await db
        .update(services)
        .set({ deletedAt: null, updatedAt: new Date() })
        .where(eq(services.id, id));
      await recordAudit(
        db,
        actor,
        "services.restore",
        null,
        `Ripristinato: ${serviceLabel(existing.name, existing.category)}`,
      );
      return readServiceOrThrow(db, id);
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
