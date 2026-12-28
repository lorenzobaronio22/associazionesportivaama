/**
 * Edition links against a real (in-memory) SQLite database: full CRUD, the
 * audit line per mutation, soft delete with restore, and no upper bound on how
 * many links one edition can carry.
 */
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { AppDb } from "../db";
import { auditLog, editions, services } from "../db/schema";
import { openMemoryDb } from "../test/d1-memory";
import type { Actor } from "./audit";
import { editionLinkStore } from "./edition-links";

const NOW = new Date("2026-03-01T09:00:00.000Z");
const LATER = new Date("2026-03-02T10:00:00.000Z");
const SERVICE_ID = "service-1";
const EDITION_ID = "edition-1";
const ACTOR: Actor = { id: "user-1", label: "Ada Web", source: "web" };

let db: AppDb;
let close: () => void;

beforeEach(async () => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  ({ db, close } = openMemoryDb());
  await db.insert(services).values({
    id: SERVICE_ID,
    name: "Retreat sul Lago",
    category: "retreat",
    createdAt: NOW,
    updatedAt: NOW,
  });
  await db.insert(editions).values({
    id: EDITION_ID,
    serviceId: SERVICE_ID,
    startsOn: "2027-06-12",
    createdAt: NOW,
    updatedAt: NOW,
  });
});

afterEach(() => {
  close();
  vi.useRealTimers();
});

describe("editionLinkStore CRUD", () => {
  it("creates a link, normalizes it and audits it", async () => {
    const link = await editionLinkStore(db).createLink(
      EDITION_ID,
      {
        name: "  Programma ",
        description: "  Iscrizioni   online ",
        url: " https://example.com/iscrizioni ",
      },
      ACTOR,
    );

    expect(link).toMatchObject({
      editionId: EDITION_ID,
      name: "Programma",
      description: "Iscrizioni online",
      url: "https://example.com/iscrizioni",
      deletedAt: null,
      createdAt: NOW.toISOString(),
      updatedAt: NOW.toISOString(),
    });
    const [entry] = await db.select().from(auditLog);
    expect(entry).toMatchObject({
      action: "edition_links.create",
      actorLabel: "Ada Web",
      source: "web",
    });
    expect(entry.detail).toBe(
      "Creato: Retreat sul Lago del 12/06/2027 — Programma — https://example.com/iscrizioni",
    );
  });

  it("lists links alphabetically and supports zero links", async () => {
    const store = editionLinkStore(db);
    expect(await store.listLinks(EDITION_ID)).toEqual([]);

    await store.createLink(
      EDITION_ID,
      { name: "Zona", url: "https://example.com/zona" },
      ACTOR,
    );
    await store.createLink(
      EDITION_ID,
      { name: "Iscrizioni", description: "Modulo", url: "https://example.com/iscrizioni" },
      ACTOR,
    );

    const links = await store.listLinks(EDITION_ID);
    expect(links.map((link) => link.name)).toEqual(["Iscrizioni", "Zona"]);
    expect(links[0].description).toBe("Modulo");
  });

  it("updates only the fields sent and audits the diff", async () => {
    const store = editionLinkStore(db);
    const created = await store.createLink(
      EDITION_ID,
      { name: "Programma", description: "Vecchio", url: "https://example.com/old" },
      ACTOR,
    );
    vi.setSystemTime(LATER);

    const updated = await store.updateLink(
      created.id,
      { description: "Nuovo", url: "https://example.com/new" },
      ACTOR,
    );

    expect(updated.name).toBe("Programma");
    expect(updated.description).toBe("Nuovo");
    expect(updated.url).toBe("https://example.com/new");
    expect(updated.updatedAt).toBe(LATER.toISOString());
    const entries = await db.select().from(auditLog);
    expect(entries).toHaveLength(2);
    expect(entries[1].action).toBe("edition_links.update");
    expect(entries[1].detail).toBe(
      "Retreat sul Lago del 12/06/2027 — Programma: " +
        "Descrizione: Vecchio → Nuovo; URL: https://example.com/old → https://example.com/new",
    );
  });

  it("writes nothing when the update asks for the stored values", async () => {
    const store = editionLinkStore(db);
    const created = await store.createLink(
      EDITION_ID,
      { name: "Programma", url: "https://example.com/programma" },
      ACTOR,
    );
    vi.setSystemTime(LATER);

    const same = await store.updateLink(
      created.id,
      { name: "  Programma  ", description: "", url: " https://example.com/programma " },
      ACTOR,
    );

    expect(same).toEqual(created);
    expect(await db.select().from(auditLog)).toHaveLength(1);
  });

  it("soft deletes and restores a link, keeping the row", async () => {
    const store = editionLinkStore(db);
    const created = await store.createLink(
      EDITION_ID,
      { name: "Programma", url: "https://example.com/programma" },
      ACTOR,
    );

    vi.setSystemTime(LATER);
    const archived = await store.removeLink(created.id, ACTOR);
    expect(archived.deletedAt).toBe(LATER.toISOString());
    expect(await store.listLinks(EDITION_ID)).toEqual([]);
    expect(await store.listLinks(EDITION_ID, { includeDeleted: true })).toHaveLength(1);

    const restored = await store.restoreLink(created.id, ACTOR);
    expect(restored.deletedAt).toBeNull();
    expect(await store.listLinks(EDITION_ID)).toHaveLength(1);

    const entries = await db.select().from(auditLog);
    expect(entries.map((entry) => entry.action)).toEqual([
      "edition_links.create",
      "edition_links.delete",
      "edition_links.restore",
    ]);
    expect(entries[1].detail).toBe(
      "Archiviato: Retreat sul Lago del 12/06/2027 — Programma — https://example.com/programma",
    );
    expect(entries[2].detail).toBe(
      "Ripristinato: Retreat sul Lago del 12/06/2027 — Programma — https://example.com/programma",
    );
  });

  it("makes an archived link read-only and refuses to restore a live one", async () => {
    const store = editionLinkStore(db);
    const created = await store.createLink(
      EDITION_ID,
      { name: "Programma", url: "https://example.com/programma" },
      ACTOR,
    );

    await expect(store.restoreLink(created.id, ACTOR)).rejects.toThrow(
      "Il link non è archiviato.",
    );

    await store.removeLink(created.id, ACTOR);
    await expect(store.updateLink(created.id, { name: "Altro" }, ACTOR)).rejects.toThrow(
      "Il link è archiviato: ripristinalo prima di modificarlo.",
    );
  });

  it("answers 404 for an unknown link", async () => {
    await expect(
      editionLinkStore(db).updateLink("missing", { name: "Altro" }, ACTOR),
    ).rejects.toThrow("Link non trovato.");
  });

  it("holds tens of links on one edition without an upper bound", async () => {
    const store = editionLinkStore(db);
    for (let index = 0; index < 30; index += 1) {
      await store.createLink(
        EDITION_ID,
        {
          name: `Link ${String(index).padStart(2, "0")}`,
          url: `https://example.com/${index}`,
        },
        ACTOR,
      );
    }

    const links = await store.listLinks(EDITION_ID);
    expect(links).toHaveLength(30);
    expect(links[0].name).toBe("Link 00");
    expect(links[29].name).toBe("Link 29");
  });

  it("refuses a write when the edition is archived", async () => {
    await db.update(editions).set({ deletedAt: NOW }).where(eq(editions.id, EDITION_ID));
    const store = editionLinkStore(db);

    await expect(
      store.createLink(EDITION_ID, { name: "Programma", url: "https://example.com" }, ACTOR),
    ).rejects.toThrow("L'edizione è archiviata: ripristinala prima di modificarla.");
  });
});

