import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import {
  MemberError,
  assertExpiryOrder,
  cardLabel,
  cardSummary,
  diffRecorder,
  formatChanges,
  formatEuro,
  formatItDate,
  hasField,
  missingFieldsOf,
  normalizeCardNumber,
  normalizeCardTier,
  normalizeCardType,
  normalizeCents,
  normalizeCodiceFiscale,
  normalizeDate,
  normalizeEmail,
  normalizeName,
  normalizeNotes,
  normalizePhone,
  normalizeProvince,
  normalizeRuolo,
  normalizeStatus,
  oneLine,
  renewalOf,
  resolveExpiry,
  type MemberCard,
  type FieldChange,
  type MemberInput,
} from "./member-rules";

/** Every date-dependent rule runs against this fixed "today". */
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-30T12:00:00Z"));
});

afterEach(() => {
  vi.useRealTimers();
});

/** The Italian message is the contract, so assert type and text together. */
function expectMemberError(run: () => unknown, message: string): void {
  let thrown: unknown;
  try {
    run();
  } catch (error) {
    thrown = error;
  }
  expect(thrown).toBeInstanceOf(MemberError);
  expect(thrown).toBeInstanceOf(Error);
  expect((thrown as Error).message).toBe(message);
}

function card(expiresOn: string, type: MemberCard["type"] = "ama"): MemberCard {
  return {
    id: `card-${type}-${expiresOn}`,
    type,
    tier: null,
    cardNumber: null,
    issuedOn: null,
    expiresOn,
    amountCents: null,
    feeCents: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

describe("normalizeDate", () => {
  it.each([
    ["12/03/1985", "1985-03-12"],
    ["1985-03-12", "1985-03-12"],
    ["1/3/1985", "1985-03-01"],
  ])("accepts %s as %s", (input, expected) => {
    expect(normalizeDate(input, "Data di nascita")).toBe(expected);
  });

  it("treats an empty or missing value as absent", () => {
    expect(normalizeDate("", "Data di nascita")).toBeNull();
    expect(normalizeDate(null, "Data di nascita")).toBeNull();
    expect(normalizeDate(undefined, "Data di nascita")).toBeNull();
  });

  it("rejects free text with the format hint", () => {
    expectMemberError(
      () => normalizeDate("12 marzo 1985", "Data di nascita"),
      "Data di nascita: usa il formato gg/mm/aaaa.",
    );
  });

  it.each(["31/02/1990", "1985-13-01"])("rejects %s as a non-existent date", (input) => {
    expectMemberError(
      () => normalizeDate(input, "Data di nascita"),
      "Data di nascita: la data non esiste.",
    );
  });

  it("rejects dates before 1900", () => {
    expectMemberError(
      () => normalizeDate("1899-12-31", "Data di nascita"),
      "Data di nascita: la data deve essere successiva al 1900.",
    );
  });

  it("rejects a future date unless allowFuture is set", () => {
    expectMemberError(
      () => normalizeDate("2026-12-01", "Data di nascita"),
      "Data di nascita: la data deve essere passata.",
    );
    expect(normalizeDate("2026-12-01", "Data di nascita", { allowFuture: true })).toBe("2026-12-01");
  });
});

describe("normalizeName", () => {
  it("collapses whitespace", () => {
    expect(normalizeName("  Anna   Maria  ")).toBe("Anna Maria");
  });

  it.each(["", "   "])("rejects %j as empty", (value) => {
    expectMemberError(() => normalizeName(value), "Il nome non può essere vuoto.");
  });

  it("accepts exactly 80 characters and rejects 81", () => {
    expect(normalizeName("a".repeat(80))).toHaveLength(80);
    expectMemberError(() => normalizeName("a".repeat(81)), "Il nome non può superare 80 caratteri.");
  });
});

describe("normalizeEmail", () => {
  it("trims and lowercases", () => {
    expect(normalizeEmail("  Anna@Example.COM ")).toBe("anna@example.com");
  });

  it.each(["anna@example", "anna@example.c", "a b@c.de"])("rejects %s", (value) => {
    expectMemberError(() => normalizeEmail(value), "Email non valida.");
  });

  it("treats an empty value as absent", () => {
    expect(normalizeEmail("")).toBeNull();
  });
});

describe("normalizePhone", () => {
  it.each(["+39 333 1234567", "3331234567", "1234", "12345"])("accepts %s", (value) => {
    expect(normalizePhone(value)).toBe(value);
  });

  it("accepts a single digit: the format is checked, not an arbitrary length", () => {
    expect(normalizePhone("1")).toBe("1");
  });

  it("rejects letters", () => {
    expectMemberError(
      () => normalizePhone("abc"),
      "Telefono non valido: usa cifre, spazi e i simboli + - / ( ).",
    );
    expectMemberError(
      () => normalizePhone("333abc123"),
      "Telefono non valido: usa cifre, spazi e i simboli + - / ( ).",
    );
  });
});

describe("normalizeCodiceFiscale", () => {
  it("uppercases and removes spaces", () => {
    expect(normalizeCodiceFiscale("rssmra85c12f205x")).toBe("RSSMRA85C12F205X");
    expect(normalizeCodiceFiscale("RSS MRA 85C12 F205X")).toBe("RSSMRA85C12F205X");
  });

  it("rejects 15 characters and non-alphanumeric values", () => {
    expectMemberError(
      () => normalizeCodiceFiscale("RSSMRA85C12F20"),
      "Il codice fiscale deve avere 16 caratteri alfanumerici.",
    );
    expectMemberError(
      () => normalizeCodiceFiscale("RSSMRA85C12F20!"),
      "Il codice fiscale deve avere 16 caratteri alfanumerici.",
    );
  });
});

describe("normalizeProvince", () => {
  it("uppercases and trims a two-letter code", () => {
    expect(normalizeProvince("va")).toBe("VA");
    expect(normalizeProvince("  va  ")).toBe("VA");
  });

  it("gives the two-letter hint for every wrong shape, whatever its length", () => {
    expectMemberError(
      () => normalizeProvince("Varese"),
      "Provincia: usa la sigla di due lettere, per esempio VA.",
    );
    expectMemberError(
      () => normalizeProvince("V1"),
      "Provincia: usa la sigla di due lettere, per esempio VA.",
    );
  });

  it("treats an empty value as absent", () => {
    expect(normalizeProvince("")).toBeNull();
    expect(normalizeProvince("   ")).toBeNull();
  });
});

describe("normalizeNotes", () => {
  it("normalizes line endings and collapses blank lines", () => {
    expect(normalizeNotes("A\r\nB")).toBe("A\nB");
    expect(normalizeNotes("A\n\n\n\nB")).toBe("A\n\nB");
  });

  it("treats whitespace as absent", () => {
    expect(normalizeNotes("   ")).toBeNull();
  });

  it("accepts 500 characters and rejects 501", () => {
    expect(normalizeNotes("a".repeat(500))).toHaveLength(500);
    expectMemberError(() => normalizeNotes("a".repeat(501)), "Note: massimo 500 caratteri.");
  });
});

describe("normalizeCents", () => {
  it("keeps integer euro cents", () => {
    expect(normalizeCents(1250, "Importo")).toBe(1250);
    expect(normalizeCents("1250", "Importo")).toBe(1250);
    expect(normalizeCents("1250,00", "Importo")).toBe(1250);
    expect(normalizeCents(0, "Importo")).toBe(0);
  });

  it("treats a missing amount as absent", () => {
    expect(normalizeCents(null, "Importo")).toBeNull();
    expect(normalizeCents(undefined, "Importo")).toBeNull();
  });

  it.each([[-1], ["abc"]])("rejects %j as an invalid amount", (value) => {
    expectMemberError(() => normalizeCents(value, "Importo"), "Importo: importo non valido.");
  });

  it("uses the label in the message", () => {
    expectMemberError(() => normalizeCents(-1, "Mora"), "Mora: importo non valido.");
  });

  it.each([["12,50"], [12.5], ["12,49"]])(
    "rejects %j instead of rounding it to whole cents",
    (value) => {
      expectMemberError(
        () => normalizeCents(value, "Importo"),
        "Importo: usa i centesimi interi, per esempio 1250 per 12,50 €.",
      );
    },
  );

  it("accepts 10.000.000 cents and rejects one more", () => {
    expect(normalizeCents(10_000_000, "Importo")).toBe(10_000_000);
    expectMemberError(() => normalizeCents(10_000_001, "Importo"), "Importo: importo troppo alto.");
  });
});

describe("normalizeRuolo / normalizeStatus", () => {
  it.each([undefined, null, "   "])("returns the fallback for %j", (value) => {
    expect(normalizeRuolo(value, "socio")).toBe("socio");
    expect(normalizeStatus(value, "active")).toBe("active");
  });

  it("normalizes case and padding", () => {
    expect(normalizeRuolo("SOCIO", "sponsor")).toBe("socio");
    expect(normalizeRuolo(" socio ", "sponsor")).toBe("socio");
  });

  it("accepts atleta", () => {
    expect(normalizeRuolo("atleta", "socio")).toBe("atleta");
    expect(normalizeRuolo(" ATLETA ", "socio")).toBe("atleta");
  });

  it("rejects unknown keys with the allowed values", () => {
    expectMemberError(
      () => normalizeRuolo("dirigente", "socio"),
      "Ruolo non valido: usa socio, tesserato, atleta, volontario, professionista, sponsor, associato.",
    );
    expectMemberError(
      () => normalizeStatus("archived", "active"),
      "Stato non valido: usa active, suspended, former.",
    );
  });
});

describe("normalizeCardType / normalizeCardTier", () => {
  it("normalizes the card type", () => {
    expect(normalizeCardType("AMA")).toBe("ama");
  });

  it("rejects a missing type", () => {
    expectMemberError(
      () => normalizeCardType(undefined),
      "Tipo tessera non valido: usa csen_member, csen_technician, ama.",
    );
  });

  it("only allows a tier on AMA cards", () => {
    expectMemberError(
      () => normalizeCardTier("gold", "csen_member"),
      "Il livello Gold/Silver vale solo per la tessera AMA.",
    );
    expect(normalizeCardTier(null, "csen_member")).toBeNull();
  });

  it("requires a tier on AMA cards", () => {
    expectMemberError(
      () => normalizeCardTier(null, "ama"),
      "Indica il livello della tessera AMA: gold o silver.",
    );
  });

  it("normalizes the tier", () => {
    expect(normalizeCardTier("GOLD", "ama")).toBe("gold");
  });

  it("rejects an unknown tier", () => {
    expectMemberError(() => normalizeCardTier("bronze", "ama"), "Livello tessera non valido: usa gold, silver.");
  });
});

describe("normalizeCardNumber", () => {
  it("trims and uppercases", () => {
    expect(normalizeCardNumber(" ab-12 ")).toBe("AB-12");
  });

  it("treats an empty value as absent", () => {
    expect(normalizeCardNumber("")).toBeNull();
  });

  it("accepts 40 characters and rejects 41", () => {
    expect(normalizeCardNumber("a".repeat(40))).toHaveLength(40);
    expectMemberError(() => normalizeCardNumber("a".repeat(41)), "Numero tessera: massimo 40 caratteri.");
  });
});

describe("resolveExpiry / assertExpiryOrder", () => {
  it("keeps an explicit expiry", () => {
    expect(resolveExpiry("2025-01-01", "2026-01-01")).toBe("2026-01-01");
  });

  it("requires an issue date when there is no expiry", () => {
    expectMemberError(
      () => resolveExpiry(null, null),
      "Indica la data di rilascio o la scadenza della tessera.",
    );
  });

  it("derives a far-future expiry from the issue date", () => {
    const expiry = resolveExpiry("2025-01-01", null);
    expect(expiry > "2200-01-01").toBe(true);
  });

  it("rejects an expiry before the issue date", () => {
    expectMemberError(
      () => assertExpiryOrder("2025-01-01", "2024-12-31"),
      "La scadenza della tessera non può precedere la data di rilascio.",
    );
  });

  it("accepts an expiry on the issue date", () => {
    expect(() => assertExpiryOrder("2025-01-01", "2025-01-01")).not.toThrow();
  });
});

describe("renewalOf", () => {
  it("reports a member without cards", () => {
    expect(renewalOf([])).toEqual({ renewalState: "not_carded", validUntil: null });
  });

  it.each([
    ["2026-11-29", "expired"],
    ["2026-11-30", "expiring"],
    ["2026-12-30", "expiring"],
    ["2026-12-31", "valid"],
  ])("reads an expiry on %s as %s", (expiresOn, state) => {
    expect(renewalOf([card(expiresOn)])).toEqual({ renewalState: state, validUntil: expiresOn });
  });

  it("uses the latest expiry regardless of input order", () => {
    const cards = [card("2026-01-01"), card("2027-06-30")];
    expect(renewalOf(cards)).toEqual({ renewalState: "valid", validUntil: "2027-06-30" });
    expect(renewalOf([...cards].reverse())).toEqual({ renewalState: "valid", validUntil: "2027-06-30" });
  });

  it("ignores cards that are not AMA", () => {
    const cards = [card("2027-06-30", "csen_member"), card("2028-01-01", "csen_technician")];
    expect(renewalOf(cards)).toEqual({ renewalState: "not_carded", validUntil: null });
  });

  it("reads the AMA expiry even when another card expires later", () => {
    const cards = [card("2026-12-31"), card("2030-01-01", "csen_technician")];
    expect(renewalOf(cards)).toEqual({ renewalState: "valid", validUntil: "2026-12-31" });
  });

  it("computes the state on the requested card type", () => {
    const cards = [card("2027-06-30"), card("2026-12-15", "csen_member")];
    expect(renewalOf(cards, "ama")).toEqual({ renewalState: "valid", validUntil: "2027-06-30" });
    expect(renewalOf(cards, "csen_member")).toEqual({ renewalState: "expiring", validUntil: "2026-12-15" });
    expect(renewalOf(cards, "csen_technician")).toEqual({ renewalState: "not_carded", validUntil: null });
  });
});

describe("missingFieldsOf", () => {
  it("lists missing attributes in COMPLETION_FIELDS order", () => {
    expect(
      missingFieldsOf({
        birthDate: "1990-01-01",
        birthPlace: "",
        email: null,
        phone: "3331234567",
        codiceFiscale: "RSSMRA85C12F205X",
      }),
    ).toEqual(["birthPlace", "email"]);
  });

  it("lists every attribute when nothing is filled in", () => {
    expect(missingFieldsOf({})).toEqual(["birthDate", "birthPlace", "email", "phone", "codiceFiscale"]);
  });
});

describe("formatItDate", () => {
  it("formats an ISO date for Italians", () => {
    expect(formatItDate("2027-02-01")).toBe("01/02/2027");
  });
});

describe("formatEuro", () => {
  it.each([
    [1250, "12,50 €"],
    [0, "0,00 €"],
    [5, "0,05 €"],
  ])("formats %i cents as %s", (cents, expected) => {
    expect(formatEuro(cents)).toBe(expected);
  });

  it("returns null for a missing amount", () => {
    expect(formatEuro(null)).toBeNull();
  });
});

describe("oneLine", () => {
  it("returns an em dash for a missing value", () => {
    expect(oneLine(null)).toBe("—");
    expect(oneLine("")).toBe("—");
  });

  it("flattens whitespace onto one line", () => {
    expect(oneLine("  a \n b ")).toBe("a b");
  });
});

describe("formatChanges", () => {
  it("returns an empty string without changes", () => {
    expect(formatChanges([])).toBe("");
  });

  it("renders one change as 'before → after'", () => {
    expect(formatChanges([{ label: "Nome", before: "Anna", after: "Anna Maria" }])).toBe(
      "Nome: Anna → Anna Maria",
    );
  });

  it("renders a missing value as an em dash", () => {
    expect(formatChanges([{ label: "Telefono", before: null, after: "3331234567" }])).toBe(
      "Telefono: — → 3331234567",
    );
  });

  it("joins multiple changes with a semicolon", () => {
    expect(
      formatChanges([
        { label: "Nome", before: "Anna", after: "Anna Maria" },
        { label: "Email", before: null, after: "anna@example.com" },
      ]),
    ).toBe("Nome: Anna → Anna Maria; Email: — → anna@example.com");
  });
});

describe("cardLabel / cardSummary", () => {
  it("appends the tier only when present", () => {
    expect(cardLabel("ama", "gold")).toBe("Tessera AMA Gold");
    expect(cardLabel("csen_member", null)).toBe("Tessera CSEN");
  });

  it("summarizes a card with its number and expiry", () => {
    expect(cardSummary("ama", "gold", "123", "2027-02-01")).toBe(
      "Tessera AMA Gold · N. 123 · scade il 01/02/2027",
    );
  });

  it("omits the number when the card has none", () => {
    expect(cardSummary("csen_member", null, null, "2027-02-01")).toBe(
      "Tessera CSEN · scade il 01/02/2027",
    );
  });
});

describe("diffRecorder", () => {
  it("records only the values that actually moved", () => {
    const changes: FieldChange[] = [];
    const diff = diffRecorder(changes);
    diff("Nome", "Anna", "Anna");
    diff("Note", null, "");
    diff("Telefono", null, "3331234567");
    expect(changes).toEqual([{ label: "Telefono", before: null, after: "3331234567" }]);
  });

  it("keeps cleared values as explicit changes", () => {
    const changes: FieldChange[] = [];
    diffRecorder(changes)("Email", "anna@example.com", null);
    expect(formatChanges(changes)).toBe("Email: anna@example.com → —");
  });
});

describe("hasField", () => {
  it("distinguishes untouched from explicitly cleared", () => {
    const cleared: MemberInput = { name: null };
    const empty: MemberInput = {};
    expect(hasField(empty, "name")).toBe(false);
    expect(hasField({ name: undefined }, "name")).toBe(false);
    expect(hasField(cleared, "name")).toBe(true);
  });
});

describe("MemberError", () => {
  it("is thrown by every validation failure", () => {
    const attempts = [
      () => normalizeName(""),
      () => normalizeEmail("anna@example"),
      () => normalizeCents(-1, "Mora"),
    ];
    for (const attempt of attempts) {
      expect(attempt).toThrow(MemberError);
      expect(attempt).toThrow(Error);
    }
  });
});
