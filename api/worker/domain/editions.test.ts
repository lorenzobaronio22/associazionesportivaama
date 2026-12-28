/**
 * Edition title on the real write path: the column is optional, updates audit
 * the change by its label, and a no-op update writes nothing.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { AppDb } from "../db";
import { auditLog, services } from "../db/schema";
import { openMemoryDb } from "../test/d1-memory";
import type { Actor } from "./audit";
import { editionStore } from "./editions";

const NOW = new Date("2026-03-01T09:00:00.000Z");
const LATER = new Date("2026-03-02T10:00:00.000Z");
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

describe("editionStore title", () => {
  it("creates an edition with a title, trims it and audits it", async () => {
    const edition = await editionStore(db).createEdition(
      { serviceId: SERVICE_ID, title: "  Retro   di primavera ", startsOn: "2027-06-12" },
      ACTOR,
    );

    expect(edition.title).toBe("Retro di primavera");
    const [entry] = await db.select().from(auditLog);
    expect(entry.action).toBe("editions.create");
    expect(entry.detail).toBe("Creata: Retreat sul Lago del 12/06/2027 — Retro di primavera");
  });

  it("keeps the title optional, null when absent", async () => {
    const edition = await editionStore(db).createEdition(
      { serviceId: SERVICE_ID, startsOn: "2027-06-12" },
      ACTOR,
    );

    expect(edition.title).toBeNull();
  });

  it("updates the title and records the change", async () => {
    const store = editionStore(db);
    await store.createEdition(
      { serviceId: SERVICE_ID, title: "Retro di primavera", startsOn: "2027-06-12" },
      ACTOR,
    );
    const id = (await store.listEditions()).find((item) => item.serviceId === SERVICE_ID)?.id ?? "";

    vi.setSystemTime(LATER);
    const updated = await store.updateEdition(id, { title: "Retro di maggio" }, ACTOR);

    expect(updated.title).toBe("Retro di maggio");
    expect(updated.updatedAt).toBe(LATER.toISOString());
    const entries = await db.select().from(auditLog);
    expect(entries).toHaveLength(2);
    expect(entries[1]).toMatchObject({ action: "editions.update", memberId: null });
    expect(entries[1].detail).toBe(
      "Retreat sul Lago del 12/06/2027: Titolo: Retro di primavera → Retro di maggio",
    );
  });

  it("clears the title with null and audits the dash", async () => {
    const store = editionStore(db);
    const created = await store.createEdition(
      { serviceId: SERVICE_ID, title: "Retro di primavera", startsOn: "2027-06-12" },
      ACTOR,
    );

    const updated = await store.updateEdition(created.id, { title: null }, ACTOR);

    expect(updated.title).toBeNull();
    const entries = await db.select().from(auditLog);
    expect(entries[1].detail).toBe(
      "Retreat sul Lago del 12/06/2027: Titolo: Retro di primavera → —",
    );
  });

  it("writes nothing when the title did not move", async () => {
    const store = editionStore(db);
    const created = await store.createEdition(
      { serviceId: SERVICE_ID, title: "Retro di primavera", startsOn: "2027-06-12" },
      ACTOR,
    );
    vi.setSystemTime(LATER);

    const same = await store.updateEdition(created.id, { title: "  Retro di primavera  " }, ACTOR);

    expect(same).toEqual(created);
    expect(await db.select().from(auditLog)).toHaveLength(1);
  });
});
