/**
 * The service archive path, run against a real (in-memory) SQLite database: the
 * row has to stay, archived editions must not block the archive, and an edition
 * still in the catalogue must.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { AppDb } from "../db";
import { auditLog, editions, services } from "../db/schema";
import { openMemoryDb } from "../test/d1-memory";
import type { Actor } from "./audit";
import { catalogStore, serviceStore } from "./catalog";

const NOW = new Date("2026-03-01T09:00:00.000Z");
const SERVICE_ID = "service-1";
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
});

afterEach(() => {
  close();
  vi.useRealTimers();
});

describe("serviceStore archive", () => {
  it("archives the service instead of deleting the row, and lists it only when asked", async () => {
    // Only an archived edition: history does not keep the service in the catalogue.
    await db.insert(editions).values({
      id: "edition-1",
      serviceId: SERVICE_ID,
      startsOn: "2026-01-10",
      deletedAt: NOW,
    });

    const store = serviceStore(db);
    const archived = await store.removeService(SERVICE_ID, ACTOR);

    expect(archived.deletedAt).toBe(NOW.toISOString());
    expect(await db.select().from(services)).toHaveLength(1);
    expect(await store.listServices()).toHaveLength(0);
    expect(await store.listServices({ includeDeleted: true })).toHaveLength(1);
    const [entry] = await db.select().from(auditLog);
    expect(entry.detail).toBe("Archiviato: Retreat sul Lago (Retreat)");
  });

  it("blocks the archive on an edition still in the catalogue and names the reason", async () => {
    // One edition still in the catalogue next to an archived one: the mixed set is
    // refused, so an archived edition never makes the blocker disappear.
    await db.insert(editions).values({ id: "edition-1", serviceId: SERVICE_ID, startsOn: "2027-06-12" });
    await db.insert(editions).values({
      id: "edition-2",
      serviceId: SERVICE_ID,
      startsOn: "2026-01-10",
      deletedAt: NOW,
    });

    const store = serviceStore(db);

    await expect(store.removeService(SERVICE_ID, ACTOR)).rejects.toThrow(
      "Il servizio ha edizioni non archiviate: archivia o elimina prima quelle.",
    );
    expect(await store.listServices()).toHaveLength(1);
  });

  it("restores the archived service", async () => {
    const store = serviceStore(db);
    await store.removeService(SERVICE_ID, ACTOR);

    const restored = await store.restoreService(SERVICE_ID, ACTOR);
    expect(restored.deletedAt).toBeNull();
    expect(await store.listServices()).toHaveLength(1);
  });

  it("refuses to restore a service that is not archived", async () => {
    await expect(serviceStore(db).restoreService(SERVICE_ID, ACTOR)).rejects.toThrow(
      "Il servizio non è archiviato.",
    );
  });

  it("refuses to restore an edition whose service is archived", async () => {
    await db.insert(editions).values({
      id: "edition-1",
      serviceId: SERVICE_ID,
      startsOn: "2026-01-10",
      deletedAt: NOW,
    });

    const store = catalogStore(db);
    await store.removeService(SERVICE_ID, ACTOR);

    await expect(store.restoreEdition("edition-1", ACTOR)).rejects.toThrow(
      "Il servizio è archiviato: ripristinalo prima di modificarlo.",
    );

    // The service comes back first, then its edition can too.
    await store.restoreService(SERVICE_ID, ACTOR);
    expect((await store.restoreEdition("edition-1", ACTOR)).deletedAt).toBeNull();
  });

  it("refuses a new edition while the service is archived", async () => {
    const store = catalogStore(db);
    await store.removeService(SERVICE_ID, ACTOR);

    await expect(
      store.createEdition({ serviceId: SERVICE_ID, startsOn: "2027-06-12" }, ACTOR),
    ).rejects.toThrow("Il servizio è archiviato: ripristinalo prima di modificarlo.");
  });

  it("refuses an edit while the service is archived", async () => {
    const store = catalogStore(db);
    await store.removeService(SERVICE_ID, ACTOR);

    await expect(store.updateService(SERVICE_ID, { name: "Altro" }, ACTOR)).rejects.toThrow(
      "Il servizio è archiviato: ripristinalo prima di modificarlo.",
    );
  });
});
