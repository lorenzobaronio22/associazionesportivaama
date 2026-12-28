/**
 * The card numbering path, run against a real (in-memory) SQLite database: the
 * number is drawn inside the card insert and the counter moves in the same
 * batch, which reading the code cannot prove.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { AppDb } from "../db";
import { auditLog, cardNumerators, memberCards, members } from "../db/schema";
import { openMemoryDb } from "../test/d1-memory";
import type { Actor } from "./audit";
import { memberCardStore } from "./member-cards";

const NOW = new Date("2026-03-01T09:00:00.000Z");
const MEMBER_ID = "member-1";
const ACTOR: Actor = { id: "user-1", label: "Ada Web", source: "web" };
const AMA_CARD = { type: "ama", tier: "gold", issuedOn: "01/02/2026", expiresOn: "31/12/2026" };

let db: AppDb;
let close: () => void;

beforeEach(async () => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  ({ db, close } = openMemoryDb());
  await db.insert(members).values({ id: MEMBER_ID, name: "Rossi Mario", createdAt: NOW, updatedAt: NOW });
  await db.insert(cardNumerators).values({
    id: "numerator-ama",
    cardType: "ama",
    nextValue: 42,
    createdAt: NOW,
    updatedAt: NOW,
  });
});

afterEach(() => {
  close();
  vi.useRealTimers();
});

describe("memberCardStore.addCard numbering", () => {
  it("gives the card the counter's number, advances it and names that number in the audit trail", async () => {
    const member = await memberCardStore(db).addCard(MEMBER_ID, AMA_CARD, ACTOR);

    expect(member.cards).toHaveLength(1);
    expect(member.cards[0].cardNumber).toBe("42");
    expect(member.cards[0].expiresOn).toBe("2026-12-31");

    const [counter] = await db.select().from(cardNumerators);
    expect(counter.nextValue).toBe(43);
    const [stored] = await db.select().from(memberCards);
    expect(stored.cardNumber).toBe("42");
    const [entry] = await db.select().from(auditLog);
    expect(entry.detail).toBe("Aggiunta: Tessera AMA Gold · N. 42 · scade il 31/12/2026");
  });

  it("consumes the counter when the caller sends exactly the next number", async () => {
    const member = await memberCardStore(db).addCard(MEMBER_ID, { ...AMA_CARD, cardNumber: "42" }, ACTOR);

    expect(member.cards[0].cardNumber).toBe("42");
    const [counter] = await db.select().from(cardNumerators);
    expect(counter.nextValue).toBe(43);
  });

  it("keeps a number typed by hand and leaves the counter where it was", async () => {
    const member = await memberCardStore(db).addCard(MEMBER_ID, { ...AMA_CARD, cardNumber: "ab-7" }, ACTOR);

    expect(member.cards[0].cardNumber).toBe("AB-7");
    const [counter] = await db.select().from(cardNumerators);
    expect(counter.nextValue).toBe(42);
    const [entry] = await db.select().from(auditLog);
    expect(entry.detail).toBe("Aggiunta: Tessera AMA Gold · N. AB-7 · scade il 31/12/2026");
  });

  it("leaves the card without a number when the card type has no counter", async () => {
    await db.delete(cardNumerators);

    const member = await memberCardStore(db).addCard(
      MEMBER_ID,
      { type: "csen_member", issuedOn: "01/02/2026", expiresOn: "31/12/2026" },
      ACTOR,
    );

    expect(member.cards[0].cardNumber).toBeNull();
    const [entry] = await db.select().from(auditLog);
    expect(entry.detail).toBe("Aggiunta: Tessera CSEN · scade il 31/12/2026");
  });
});
