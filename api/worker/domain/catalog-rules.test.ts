import { describe, expect, it } from "vite-plus/test";
import {
  EDITION_NOT_ARCHIVED,
  assertEditionArchived,
  assertEditionDeletable,
  assertEditionEditable,
  assertEditionOrder,
  normalizeEditionDate,
  normalizeEditionLocation,
  normalizeEditionPrice,
  normalizeEditionStart,
  normalizeEditionTitle,
  normalizeIssuer,
  normalizeServiceCategory,
  normalizeServiceName,
} from "./catalog-rules";
import { normalizeNotes } from "./member-rules";
import { expectError } from "../test/expect-error";

describe("normalizeServiceName", () => {
  it("collapses whitespace", () => {
    expect(normalizeServiceName("  Retreat   sul  lago ")).toBe("Retreat sul lago");
  });

  it.each(["", "   ", null, undefined])("rejects %j as missing", (value) => {
    expectError(() => normalizeServiceName(value), "Il nome del servizio è obbligatorio.");
  });

  it("accepts exactly 80 characters and rejects 81", () => {
    expect(normalizeServiceName("a".repeat(80))).toHaveLength(80);
    expectError(
      () => normalizeServiceName("a".repeat(81)),
      "Nome del servizio: massimo 80 caratteri.",
    );
  });
});

describe("normalizeServiceCategory", () => {
  it("normalizes the key", () => {
    expect(normalizeServiceCategory("RETREAT")).toBe("retreat");
    expect(normalizeServiceCategory(" team_building ")).toBe("team_building");
  });

  it("rejects an unknown category with the allowed values", () => {
    expectError(
      () => normalizeServiceCategory("workshop"),
      "Categoria non valida: usa event, retreat, training, team_building.",
    );
  });

  it("rejects a missing category", () => {
    expectError(
      () => normalizeServiceCategory(undefined),
      "Categoria non valida: usa event, retreat, training, team_building.",
    );
  });
});

describe("normalizeIssuer", () => {
  it.each([null, undefined, "", "  "])( "treats %j as absent", (value) => {
    expect(normalizeIssuer(value)).toBeNull();
  });

  it("normalizes the issuer", () => {
    expect(normalizeIssuer("CSEN")).toBe("csen");
  });

  it("rejects an unknown issuer", () => {
    expectError(() => normalizeIssuer("federazione"), "Ente non valido: usa ama, csen, csi, other.");
  });
});

describe("normalizeEditionDate", () => {
  it("accepts Italian and ISO forms, future included", () => {
    expect(normalizeEditionDate("14/03/2027", "Data dell'edizione")).toBe("2027-03-14");
    expect(normalizeEditionDate("2027-03-14", "Data dell'edizione")).toBe("2027-03-14");
  });

  it("uses the label in the message", () => {
    expectError(
      () => normalizeEditionDate("14 marzo 2027", "Fine dell'edizione"),
      "Fine dell'edizione: usa il formato gg/mm/aaaa.",
    );
  });

  it("treats an empty value as absent", () => {
    expect(normalizeEditionDate("", "Fine dell'edizione")).toBeNull();
  });
});

describe("normalizeEditionStart", () => {
  it.each(["", "   ", null, undefined])("rejects %j as missing", (value) => {
    expectError(() => normalizeEditionStart(value), "Indica la data dell'edizione.");
  });

  it("accepts ISO and Italian dates", () => {
    expect(normalizeEditionStart("2027-04-14")).toBe("2027-04-14");
    expect(normalizeEditionStart("14/04/2027")).toBe("2027-04-14");
  });

  it("keeps the format message for a malformed date", () => {
    expectError(
      () => normalizeEditionStart("14 aprile 2027"),
      "Data dell'edizione: usa il formato gg/mm/aaaa.",
    );
  });
});

describe("assertEditionOrder", () => {
  it("accepts a one-day and a multi-day edition", () => {
    expect(() => assertEditionOrder("2027-03-14", null)).not.toThrow();
    expect(() => assertEditionOrder("2027-03-14", "2027-03-14")).not.toThrow();
    expect(() => assertEditionOrder("2027-03-14", "2027-03-16")).not.toThrow();
  });

  it("rejects an end before the start", () => {
    expectError(
      () => assertEditionOrder("2027-03-14", "2027-03-13"),
      "La fine dell'edizione non può precedere l'inizio.",
    );
  });
});

describe("normalizeEditionPrice", () => {
  it("keeps integer euro cents", () => {
    expect(normalizeEditionPrice(4500)).toBe(4500);
    expect(normalizeEditionPrice("4500")).toBe(4500);
    expect(normalizeEditionPrice(null)).toBeNull();
  });

  it("rejects a negative amount", () => {
    expectError(() => normalizeEditionPrice(-1), "Prezzo: importo non valido.");
  });

  it("rejects fractions of a cent instead of rounding", () => {
    expectError(
      () => normalizeEditionPrice(12.5),
      "Prezzo: usa i centesimi interi, per esempio 1250 per 12,50 €.",
    );
  });
});

describe("service and edition notes", () => {
  it("treats whitespace as absent", () => {
    expect(normalizeNotes("   ")).toBeNull();
  });

  it("accepts 500 characters and rejects 501", () => {
    expect(normalizeNotes("a".repeat(500))).toHaveLength(500);
    expectError(() => normalizeNotes("a".repeat(501)), "Note: massimo 500 caratteri.");
  });
});

describe("normalizeEditionTitle", () => {
  it.each([null, undefined, "", "   "])("treats %j as absent", (value) => {
    expect(normalizeEditionTitle(value)).toBeNull();
  });

  it("collapses whitespace and keeps the title", () => {
    expect(normalizeEditionTitle("  Retreat   di primavera ")).toBe("Retreat di primavera");
  });

  it("accepts 80 characters and rejects 81", () => {
    expect(normalizeEditionTitle("a".repeat(80))).toHaveLength(80);
    expectError(
      () => normalizeEditionTitle("a".repeat(81)),
      "Titolo: massimo 80 caratteri.",
    );
  });
});

describe("normalizeEditionLocation", () => {
  it("treats whitespace as absent", () => {
    expect(normalizeEditionLocation("   ")).toBeNull();
  });

  it("accepts 80 characters and rejects 81", () => {
    expect(normalizeEditionLocation("a".repeat(80))).toHaveLength(80);
    expectError(() => normalizeEditionLocation("a".repeat(81)), "Luogo: massimo 80 caratteri.");
  });
});

describe("assertEditionEditable", () => {
  it("allows a live edition", () => {
    expect(() => assertEditionEditable(null)).not.toThrow();
  });

  it("refuses an archived edition until it is restored", () => {
    expectError(
      () => assertEditionEditable("2026-05-01T10:00:00.000Z"),
      "L'edizione è archiviata: ripristinala prima di modificarla.",
    );
  });
});

describe("assertEditionDeletable", () => {
  it("archives an edition with no active registrations without a second confirmation", () => {
    expect(() => assertEditionDeletable(0, false)).not.toThrow();
  });

  it("refuses an unconfirmed deletion while registrations are active", () => {
    expectError(
      () => assertEditionDeletable(2, false),
      "L'edizione ha iscrizioni attive: conferma per annullarle ed eliminarla.",
    );
  });

  it("accepts the confirmed deletion that cancels them", () => {
    expect(() => assertEditionDeletable(2, true)).not.toThrow();
    expect(() => assertEditionDeletable(0, true)).not.toThrow();
  });
});

describe("assertEditionArchived", () => {
  it("refuses to restore an edition that is in the catalogue", () => {
    expectError(() => assertEditionArchived(null), EDITION_NOT_ARCHIVED);
  });

  it("accepts an archived edition", () => {
    expect(() => assertEditionArchived("2026-05-01T10:00:00.000Z")).not.toThrow();
  });
});
