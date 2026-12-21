import { and, asc, eq, gte, isNull, type SQL } from "drizzle-orm";
import type { AppDb } from "../db";
import { editions, participations, services } from "../db/schema";
import { recordAudit, type Actor } from "./audit";
import { ISSUER_LABELS } from "./catalog-fields";
import {
  countParticipations,
  editionSelection,
  readEdition,
  readEditionOrThrow,
  readService,
  readServiceOrThrow,
  toEditionView,
  type EditionView,
} from "./catalog-records";
import {
  CatalogError,
  assertEditionArchived,
  assertEditionDeletable,
  assertEditionEditable,
  assertEditionOrder,
  assertServiceEditable,
  normalizeEditionDate,
  normalizeEditionLocation,
  normalizeEditionPrice,
  normalizeEditionTitle,
  normalizeIssuer,
  type EditionInput,
} from "./catalog-rules";
import {
  diffRecorder,
  formatChanges,
  formatEuro,
  formatItDate,
  hasField,
  normalizeNotes,
  todayIso,
  type FieldChange,
} from "./member-rules";

/**
 * The write path for dated editions. An edition only exists inside a service;
 * the invariants that protect past registrations (never move an edition with
 * participants, never archive one whose roster is still active without a
 * confirmation) live here.
 */
export function editionStore(db: AppDb) {
  return {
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
        .select(editionSelection)
        .from(editions)
        .innerJoin(services, eq(editions.serviceId, services.id))
        .where(and(...conditions))
        .orderBy(asc(editions.startsOn), asc(editions.id));

      return rows.map(toEditionView);
    },

    getEdition: (id: string) => readEdition(db, id),

    async createEdition(input: EditionInput, actor: Actor): Promise<EditionView> {
      const serviceId = input.serviceId?.trim();
      if (!serviceId) throw new CatalogError("Indica il servizio dell'edizione.");
      const service = await readServiceOrThrow(db, serviceId);
      assertServiceEditable(service.deletedAt);

      const startsOn = normalizeEditionDate(input.startsOn, "Data dell'edizione");
      if (!startsOn) throw new CatalogError("Indica la data dell'edizione.");
      const endsOn = normalizeEditionDate(input.endsOn, "Fine dell'edizione");
      assertEditionOrder(startsOn, endsOn);

      const title = normalizeEditionTitle(input.title);
      const location = normalizeEditionLocation(input.location);
      const issuer = normalizeIssuer(input.issuer);
      const priceCents = normalizeEditionPrice(input.priceCents);
      const notes = normalizeNotes(input.notes);

      const now = new Date();
      const id = crypto.randomUUID();
      await db.insert(editions).values({
        id,
        serviceId,
        title,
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
        `Creata: ${service.name} del ${formatItDate(startsOn)}${title ? ` — ${title}` : ""}${location ? ` — ${location}` : ""}`,
      );

      return readEditionOrThrow(db, id);
    },

    async updateEdition(id: string, input: EditionInput, actor: Actor): Promise<EditionView> {
      const existing = await readEditionOrThrow(db, id);
      assertEditionEditable(existing.deletedAt);

      const patch: Partial<typeof editions.$inferInsert> = {};
      const changes: FieldChange[] = [];
      const diff = diffRecorder(changes);

      if (hasField(input, "serviceId")) {
        const serviceId = input.serviceId?.trim();
        if (!serviceId) throw new CatalogError("Indica il servizio dell'edizione.");
        if (serviceId !== existing.serviceId) {
          if ((await countParticipations(db, id)) > 0) {
            throw new CatalogError("L'edizione ha iscrizioni: non puoi cambiare servizio.");
          }
          const service = await readServiceOrThrow(db, serviceId);
          diff("Servizio", existing.service.name, service.name);
          patch.serviceId = serviceId;
        }
      }

      if (hasField(input, "title")) {
        const title = normalizeEditionTitle(input.title);
        diff("Titolo", existing.title, title);
        patch.title = title;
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
        const notes = normalizeNotes(input.notes);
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

      return readEditionOrThrow(db, id);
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
      const existing = await readEditionOrThrow(db, id);
      if (existing.deletedAt) return existing;

      const active = await countParticipations(db, id, { activeOnly: true });
      assertEditionDeletable(active, options?.cancelParticipations === true);

      const now = new Date();
      const archive = db
        .update(editions)
        .set({ deletedAt: now, updatedAt: now })
        .where(eq(editions.id, id));
      if (active > 0) {
        // One batch is one transaction: cancelling the roster and archiving the
        // edition cannot leave one of the two applied on its own.
        await db.batch([
          db
            .update(participations)
            .set({ cancelledAt: now, updatedAt: now })
            .where(and(eq(participations.editionId, id), isNull(participations.cancelledAt))),
          archive,
        ]);
      } else {
        await archive;
      }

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
      return readEditionOrThrow(db, id);
    },

    async restoreEdition(id: string, actor: Actor): Promise<EditionView> {
      const existing = await readEditionOrThrow(db, id);
      assertEditionArchived(existing.deletedAt);
      // An archived service hides its editions, so it comes back first.
      assertServiceEditable((await readService(db, existing.serviceId))?.deletedAt ?? null);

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
      return readEditionOrThrow(db, id);
    },
  };
}
