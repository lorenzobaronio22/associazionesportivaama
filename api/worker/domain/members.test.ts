/**
 * `memberStore.update` against a real (in-memory) SQLite database: which columns
 * a request really moves, the audit line it appends, and the fact that a request
 * which changes nothing writes nothing. Reading the code cannot prove any of it,
 * because the update, the audit row and the reader are three statements.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { AppDb } from "../db";
import { auditLog, members } from "../db/schema";
import { openMemoryDb } from "../test/d1-memory";
import type { Actor } from "./audit";
import { readMemberOrThrow } from "./member-records";
import { memberStore } from "./members";

const NOW = new Date("2026-03-01T09:00:00.000Z");
const LATER = new Date("2026-03-02T10:00:00.000Z");
const MEMBER_ID = "member-1";
const ACTOR: Actor = { id: "user-1", label: "Ada Web", source: "web" };

let db: AppDb;
let close: () => void;

beforeEach(async () => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  ({ db, close } = openMemoryDb());
  await db.insert(members).values({
    id: MEMBER_ID,
    name: "Rossi Mario",
    birthProvince: "VA",
    email: "mario@example.com",
    phone: "+39 333 111 2222",
    ruolo: "socio",
    status: "active",
    whatsappGroup: false,
    createdAt: NOW,
    updatedAt: NOW,
  });
});

afterEach(() => {
  close();
  vi.useRealTimers();
});

describe("memberStore.update", () => {
  it("moves the named column and the timestamp, and nothing else", async () => {
    const before = await readMemberOrThrow(db, MEMBER_ID);
    vi.setSystemTime(LATER);

    const member = await memberStore(db).update(MEMBER_ID, { phone: "+39 333 999 0000" }, ACTOR);

    // One equality over the whole member: every other column, and `createdAt`,
    // must still read exactly as it did before the request.
    expect(member).toEqual({ ...before, phone: "+39 333 999 0000", updatedAt: LATER.toISOString() });
  });

  it("audits the changed fields in one line, with their labels and Italian values", async () => {
    const member = await memberStore(db).update(
      MEMBER_ID,
      {
        name: "  Rossi   Mario Luigi ",
        // Normalizes back to the value already stored, so it is not a change.
        birthProvince: "va",
        // Emptied on purpose: the audit line shows the dash for "no value".
        phone: " ",
        ruolo: "atleta",
        status: "suspended",
        whatsappGroup: true,
        notes: "   ",
      },
      ACTOR,
    );

    // The write agrees with the line: the same normalizers produced both.
    expect(member.name).toBe("Rossi Mario Luigi");
    expect(member.phone).toBeNull();

    const entries = await db.select().from(auditLog);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      action: "members.update",
      memberId: MEMBER_ID,
      actorLabel: "Ada Web",
    });
    expect(entries[0].detail).toBe(
      "Nome: Rossi Mario → Rossi Mario Luigi; Telefono: +39 333 111 2222 → —; " +
        "Ruolo: Socio → Atleta; Stato: Attivo → Sospeso; Gruppo WhatsApp: No → Sì",
    );
  });

  it("writes nothing when the request asks for the values already stored", async () => {
    const before = await readMemberOrThrow(db, MEMBER_ID);

    const member = await memberStore(db).update(
      MEMBER_ID,
      {
        // Same values in a different shape: the normalizers bring them back.
        name: "  Rossi Mario ",
        email: "MARIO@example.com",
        birthProvince: " va ",
        ruolo: "socio",
        status: "active",
        whatsappGroup: false,
        notes: "",
        birthDate: null,
      },
      ACTOR,
    );

    // Not even `updatedAt` moved, and nothing was appended: a form saved
    // unchanged is not an event.
    expect(member).toEqual(before);
    expect(await db.select().from(auditLog)).toEqual([]);
  });
});
