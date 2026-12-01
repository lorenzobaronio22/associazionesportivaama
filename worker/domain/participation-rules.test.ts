import { describe, expect, it } from "vitest";
import { DomainError } from "./errors";
import {
  deriveVatRegime,
  isCardValidOn,
  isMemberActiveOn,
  normalizeContributionKind,
  normalizeVatRegime,
  overrideVatRegime,
  resolveAmount,
  validCardOn,
  type CardEvidence,
  type MembershipOn,
} from "./participation-rules";

/** The Italian message is the contract; DomainError is the family the routes map. */
function expectError(run: () => unknown, message: string): void {
  let thrown: unknown;
  try {
    run();
  } catch (error) {
    thrown = error;
  }
  expect(thrown).toBeInstanceOf(DomainError);
  expect((thrown as Error).message).toBe(message);
}

function card(expiresOn: string, overrides: Partial<CardEvidence> = {}): CardEvidence {
  return {
    type: "ama",
    tier: "gold",
    cardNumber: "123",
    issuedOn: "2026-01-01",
    expiresOn,
    ...overrides,
  };
}

function member(overrides: Partial<MembershipOn> = {}): MembershipOn {
  return { status: "active", joinedAt: null, deletedAt: null, ...overrides };
}

const EDITION_DATE = "2027-03-14";

describe("isCardValidOn", () => {
  it("includes the issue day and the expiry day", () => {
    expect(isCardValidOn({ issuedOn: "2026-01-01", expiresOn: "2027-03-14" }, EDITION_DATE)).toBe(true);
    expect(isCardValidOn({ issuedOn: "2027-03-14", expiresOn: "2028-03-14" }, EDITION_DATE)).toBe(true);
  });

  it("excludes the days around the validity period", () => {
    expect(isCardValidOn({ issuedOn: "2026-01-01", expiresOn: "2027-03-13" }, EDITION_DATE)).toBe(false);
    expect(isCardValidOn({ issuedOn: "2027-03-15", expiresOn: "2028-03-14" }, EDITION_DATE)).toBe(false);
  });

  it("treats a card without an issue date as valid from the beginning", () => {
    expect(isCardValidOn({ issuedOn: null, expiresOn: "2027-03-14" }, EDITION_DATE)).toBe(true);
    expect(isCardValidOn({ issuedOn: null, expiresOn: "2027-03-13" }, EDITION_DATE)).toBe(false);
  });
});

describe("validCardOn", () => {
  it("returns the card expiring last among those valid on the date", () => {
    const cards = [card("2027-01-01"), card("2028-06-30"), card("2027-03-14")];
    expect(validCardOn(cards, EDITION_DATE)?.expiresOn).toBe("2028-06-30");
  });

  it("ignores cards that are not valid on the date", () => {
    const cards = [card("2026-12-31"), card("2029-01-01", { issuedOn: "2028-01-01" })];
    expect(validCardOn(cards, EDITION_DATE)).toBeNull();
  });

  it("returns null without cards", () => {
    expect(validCardOn([], EDITION_DATE)).toBeNull();
  });
});

describe("isMemberActiveOn", () => {
  it("accepts an active member, with or without a join date", () => {
    expect(isMemberActiveOn(member(), EDITION_DATE)).toBe(true);
    expect(isMemberActiveOn(member({ joinedAt: "2020-01-01" }), EDITION_DATE)).toBe(true);
    expect(isMemberActiveOn(member({ joinedAt: EDITION_DATE }), EDITION_DATE)).toBe(true);
  });

  it("rejects a member who joined after the edition", () => {
    expect(isMemberActiveOn(member({ joinedAt: "2027-03-15" }), EDITION_DATE)).toBe(false);
  });

  it.each(["suspended", "former"] as const)("rejects a %s member", (status) => {
    expect(isMemberActiveOn(member({ status }), EDITION_DATE)).toBe(false);
  });

  it("rejects an archived member", () => {
    expect(
      isMemberActiveOn(member({ deletedAt: "2026-01-01T00:00:00.000Z" }), EDITION_DATE),
    ).toBe(false);
  });
});

describe("deriveVatRegime", () => {
  it("gives no regime to a free participation", () => {
    expect(
      deriveVatRegime({
        contributionKind: "free",
        member: member(),
        cards: [card("2028-01-01")],
        editionDate: EDITION_DATE,
      }),
    ).toEqual({ vatRegime: null, vatBasis: "Gratuito: nessun corrispettivo." });
  });

  it("keeps a donation outside the scope", () => {
    expect(
      deriveVatRegime({
        contributionKind: "donation",
        member: member({ status: "former" }),
        cards: [],
        editionDate: EDITION_DATE,
      }),
    ).toEqual({
      vatRegime: "not_subject",
      vatBasis: "Donazione: fuori dal campo di applicazione.",
    });
  });

  it("quotes the valid card when an active member has one", () => {
    expect(
      deriveVatRegime({
        contributionKind: "standard",
        member: member({ joinedAt: "2020-01-01" }),
        cards: [card("2028-01-01")],
        editionDate: EDITION_DATE,
      }),
    ).toEqual({
      vatRegime: "not_subject",
      vatBasis: "Tessera AMA Gold n. 123 valida al 14/03/2027.",
    });
  });

  it("omits the number when the card has none", () => {
    const result = deriveVatRegime({
      contributionKind: "standard",
      member: member(),
      cards: [card("2028-01-01", { cardNumber: null })],
      editionDate: EDITION_DATE,
    });
    expect(result.vatBasis).toBe("Tessera AMA Gold valida al 14/03/2027.");
  });

  it("leaves the regime undetermined when no card is valid on the date", () => {
    expect(
      deriveVatRegime({
        contributionKind: "standard",
        member: member(),
        cards: [card("2027-03-13")],
        editionDate: EDITION_DATE,
      }),
    ).toEqual({ vatRegime: null, vatBasis: "Nessuna tessera valida al 14/03/2027." });
  });

  it("leaves the regime undetermined when the member is not active on the date", () => {
    const expected = { vatRegime: null, vatBasis: "Associato non attivo al 14/03/2027." };
    expect(
      deriveVatRegime({
        contributionKind: "standard",
        member: member({ status: "suspended" }),
        cards: [card("2028-01-01")],
        editionDate: EDITION_DATE,
      }),
    ).toEqual(expected);
    expect(
      deriveVatRegime({
        contributionKind: "standard",
        member: member({ joinedAt: "2027-03-15" }),
        cards: [card("2028-01-01")],
        editionDate: EDITION_DATE,
      }),
    ).toEqual(expected);
  });

  it("never guesses a regime: an undetermined participation stays null", () => {
    const result = deriveVatRegime({
      contributionKind: "standard",
      member: member({ deletedAt: "2026-01-01T00:00:00.000Z" }),
      cards: [],
      editionDate: EDITION_DATE,
    });
    expect(result.vatRegime).toBeNull();
  });
});

describe("normalizeContributionKind", () => {
  it("keeps the fallback when the value is absent", () => {
    expect(normalizeContributionKind(undefined, "standard")).toBe("standard");
    expect(normalizeContributionKind("  ", "donation")).toBe("donation");
  });

  it("normalizes the key", () => {
    expect(normalizeContributionKind("DONATION", "standard")).toBe("donation");
  });

  it("rejects an unknown kind", () => {
    expectError(
      () => normalizeContributionKind("omaggio", "standard"),
      "Contribuzione non valida: usa standard, donation, free.",
    );
  });
});

describe("resolveAmount", () => {
  it("keeps a standard amount, decided or not", () => {
    expect(resolveAmount("standard", 4500)).toBe(4500);
    expect(resolveAmount("standard", null)).toBeNull();
    expect(resolveAmount("donation", 10000)).toBe(10000);
  });

  it("forces a free participation to zero", () => {
    expect(resolveAmount("free", null)).toBe(0);
    expect(resolveAmount("free", 0)).toBe(0);
  });

  it("refuses a free participation that carries money", () => {
    expectError(
      () => resolveAmount("free", 4500),
      "Una partecipazione gratuita deve avere importo 0.",
    );
  });

  it("keeps the shared cents validation", () => {
    expectError(() => resolveAmount("standard", -1), "Importo: importo non valido.");
  });
});

describe("normalizeVatRegime / overrideVatRegime", () => {
  it("normalizes the key", () => {
    expect(normalizeVatRegime("TAXABLE")).toBe("taxable");
  });

  it("rejects an unknown regime", () => {
    expectError(
      () => normalizeVatRegime("esente"),
      "Regime IVA non valido: usa not_subject, exempt, taxable.",
    );
  });

  it("freezes an explicit choice with its reason", () => {
    expect(overrideVatRegime("taxable", "  accordo con il commercialista ")).toEqual({
      vatRegime: "taxable",
      vatBasis: "Forzato: accordo con il commercialista",
    });
  });

  it("requires the reason", () => {
    expectError(
      () => overrideVatRegime("exempt", "   "),
      "Indica il motivo della scelta del regime IVA.",
    );
    expectError(
      () => overrideVatRegime("exempt", null),
      "Indica il motivo della scelta del regime IVA.",
    );
  });
});
