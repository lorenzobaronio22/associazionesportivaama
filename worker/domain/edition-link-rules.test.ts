import { describe, expect, it } from "vitest";
import {
  LINK_ARCHIVED,
  LINK_NOT_ARCHIVED,
  assertLinkArchived,
  assertLinkEditable,
  normalizeLinkDescription,
  normalizeLinkName,
  normalizeLinkUrl,
} from "./edition-link-rules";
import { DomainError } from "./errors";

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

describe("normalizeLinkName", () => {
  it("collapses whitespace", () => {
    expect(normalizeLinkName("  Programma   ufficiale ")).toBe("Programma ufficiale");
  });

  it.each(["", "   ", null, undefined])("rejects %j as missing", (value) => {
    expectError(() => normalizeLinkName(value), "Il nome del link è obbligatorio.");
  });

  it("accepts exactly 80 characters and rejects 81", () => {
    expect(normalizeLinkName("a".repeat(80))).toHaveLength(80);
    expectError(
      () => normalizeLinkName("a".repeat(81)),
      "Nome del link: massimo 80 caratteri.",
    );
  });
});

describe("normalizeLinkDescription", () => {
  it("treats whitespace as absent", () => {
    expect(normalizeLinkDescription("   ")).toBeNull();
    expect(normalizeLinkDescription(null)).toBeNull();
  });

  it("accepts 500 characters and rejects 501", () => {
    expect(normalizeLinkDescription("a".repeat(500))).toHaveLength(500);
    expectError(
      () => normalizeLinkDescription("a".repeat(501)),
      "Descrizione del link: massimo 500 caratteri.",
    );
  });
});

describe("normalizeLinkUrl", () => {
  it.each([
    "https://example.com/iscrizioni",
    "http://example.com",
    "  https://example.com/path?q=1#top  ",
  ])("accepts %j", (value) => {
    expect(normalizeLinkUrl(value)).toBe(value.trim());
  });

  it.each([null, undefined, "", "   "])("rejects %j as missing", (value) => {
    expectError(() => normalizeLinkUrl(value), "L'URL del link è obbligatorio.");
  });

  it.each(["example.com", "non è un url", "mailto:info@example.com", "ftp://example.com/file"])(
    "rejects %j as not an http(s) URL",
    (value) => {
      expectError(
        () => normalizeLinkUrl(value),
        "URL del link non valido: usa un indirizzo http o https.",
      );
    },
  );

  it("rejects a URL past 2048 characters", () => {
    const long = `https://example.com/${"a".repeat(2048)}`;
    expectError(
      () => normalizeLinkUrl(long),
      "URL del link: massimo 2048 caratteri.",
    );
  });
});

describe("link archive guards", () => {
  it("allows a live link and refuses an archived one", () => {
    expect(() => assertLinkEditable(null)).not.toThrow();
    expectError(
      () => assertLinkEditable("2026-05-01T10:00:00.000Z"),
      LINK_ARCHIVED,
    );
  });

  it("restores only an archived link", () => {
    expectError(() => assertLinkArchived(null), LINK_NOT_ARCHIVED);
    expect(() => assertLinkArchived("2026-05-01T10:00:00.000Z")).not.toThrow();
  });
});
