import { and, asc, eq, isNull, type SQL } from "drizzle-orm";
import type { AppDb } from "../db";
import { editionLinks } from "../db/schema";
import { recordAudit, type Actor } from "./audit";
import { readEditionOrThrow, type EditionView } from "./catalog-records";
import { assertEditionEditable } from "./catalog-rules";
import {
  assertLinkArchived,
  assertLinkEditable,
  normalizeLinkDescription,
  normalizeLinkName,
  normalizeLinkUrl,
  type EditionLinkInput,
} from "./edition-link-rules";
import { orNotFound } from "./errors";
import {
  diffRecorder,
  formatChanges,
  formatItDate,
  hasField,
  isoDateTime,
  type FieldChange,
} from "./member-rules";
import type { EditionLink } from "./wire";

export const EDITION_LINK_NOT_FOUND = "Link non trovato.";

export type { EditionLink, EditionLinkInput };

function toLink(row: typeof editionLinks.$inferSelect): EditionLink {
  return {
    id: row.id,
    editionId: row.editionId,
    name: row.name,
    description: row.description,
    url: row.url,
    deletedAt: row.deletedAt ? isoDateTime(row.deletedAt) : null,
    createdAt: isoDateTime(row.createdAt),
    updatedAt: isoDateTime(row.updatedAt),
  };
}

/**
 * The write path for an edition's web links. Every link belongs to one edition
 * and is archived, never removed, so it can be restored later. Links live in
 * their own table, so an edition can carry zero or many without an upper bound.
 */
export function editionLinkStore(db: AppDb) {
  const readLink = async (id: string): Promise<EditionLink | null> => {
    const [row] = await db.select().from(editionLinks).where(eq(editionLinks.id, id)).limit(1);
    return row ? toLink(row) : null;
  };

  const readLinkOrThrow = (id: string) => orNotFound(readLink(id), EDITION_LINK_NOT_FOUND);

  /** An edition must exist and be editable before any of its links changes. */
  const readEditableEdition = async (editionId: string): Promise<EditionView> => {
    const edition = await readEditionOrThrow(db, editionId);
    assertEditionEditable(edition.deletedAt);
    return edition;
  };

  const labelOf = (edition: EditionView, name: string) =>
    `${edition.service.name} del ${formatItDate(edition.startsOn)} — ${name}`;

  return {
    /** Active links of one edition, alphabetical; archived ones only on request. */
    async listLinks(
      editionId: string,
      options?: { includeDeleted?: boolean },
    ): Promise<EditionLink[]> {
      const conditions: SQL[] = [eq(editionLinks.editionId, editionId)];
      if (!options?.includeDeleted) conditions.push(isNull(editionLinks.deletedAt));

      const rows = await db
        .select()
        .from(editionLinks)
        .where(and(...conditions))
        .orderBy(asc(editionLinks.name), asc(editionLinks.id));
      return rows.map(toLink);
    },

    async createLink(
      editionId: string,
      input: EditionLinkInput,
      actor: Actor,
    ): Promise<EditionLink> {
      const edition = await readEditableEdition(editionId);
      const name = normalizeLinkName(input.name);
      const description = normalizeLinkDescription(input.description);
      const url = normalizeLinkUrl(input.url);

      const now = new Date();
      const id = crypto.randomUUID();
      await db.insert(editionLinks).values({
        id,
        editionId,
        name,
        description,
        url,
        createdAt: now,
        updatedAt: now,
      });
      await recordAudit(
        db,
        actor,
        "edition_links.create",
        null,
        `Creato: ${labelOf(edition, name)} — ${url}`,
      );

      return readLinkOrThrow(id);
    },

    async updateLink(
      id: string,
      input: EditionLinkInput,
      actor: Actor,
    ): Promise<EditionLink> {
      const existing = await readLinkOrThrow(id);
      assertLinkEditable(existing.deletedAt);
      const edition = await readEditableEdition(existing.editionId);

      const patch: Partial<typeof editionLinks.$inferInsert> = {};
      const changes: FieldChange[] = [];
      const diff = diffRecorder(changes);

      if (hasField(input, "name")) {
        const name = normalizeLinkName(input.name);
        diff("Nome", existing.name, name);
        patch.name = name;
      }

      if (hasField(input, "description")) {
        const description = normalizeLinkDescription(input.description);
        diff("Descrizione", existing.description, description);
        patch.description = description;
      }

      if (hasField(input, "url")) {
        const url = normalizeLinkUrl(input.url);
        diff("URL", existing.url, url);
        patch.url = url;
      }

      if (changes.length === 0) return existing;

      patch.updatedAt = new Date();
      await db.update(editionLinks).set(patch).where(eq(editionLinks.id, id));
      await recordAudit(
        db,
        actor,
        "edition_links.update",
        null,
        `${labelOf(edition, existing.name)}: ${formatChanges(changes)}`,
      );

      return readLinkOrThrow(id);
    },

    /** Soft delete: the link stays in the database and can be restored. */
    async removeLink(id: string, actor: Actor): Promise<EditionLink> {
      const existing = await readLinkOrThrow(id);
      if (existing.deletedAt) return existing;
      const edition = await readEditableEdition(existing.editionId);

      const now = new Date();
      await db
        .update(editionLinks)
        .set({ deletedAt: now, updatedAt: now })
        .where(eq(editionLinks.id, id));
      await recordAudit(
        db,
        actor,
        "edition_links.delete",
        null,
        `Archiviato: ${labelOf(edition, existing.name)} — ${existing.url}`,
      );
      return readLinkOrThrow(id);
    },

    async restoreLink(id: string, actor: Actor): Promise<EditionLink> {
      const existing = await readLinkOrThrow(id);
      assertLinkArchived(existing.deletedAt);
      const edition = await readEditableEdition(existing.editionId);

      await db
        .update(editionLinks)
        .set({ deletedAt: null, updatedAt: new Date() })
        .where(eq(editionLinks.id, id));
      await recordAudit(
        db,
        actor,
        "edition_links.restore",
        null,
        `Ripristinato: ${labelOf(edition, existing.name)} — ${existing.url}`,
      );
      return readLinkOrThrow(id);
    },
  };
}

export type EditionLinkStore = ReturnType<typeof editionLinkStore>;
