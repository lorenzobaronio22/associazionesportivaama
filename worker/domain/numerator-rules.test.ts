import { describe, expect, it } from "vitest";
import { DomainError } from "./errors";
import {
  NUMERATOR_ARCHIVED,
  NUMERATOR_NOT_ARCHIVED,
  NUMERATOR_RESTORE_CONFLICT,
  NUMERATOR_TYPE_TAKEN,
  assertNumeratorArchived,
  assertNumeratorEditable,
  assertNumeratorRestorable,
  assertTypeFreeOfNumerator,
  normalizeNumeratorType,
  normalizeNumeratorValue,
  planCardNumber,
} from "./numerator-rules";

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

describe("normalizeNumeratorType", () => {
  it("normalizes a card type used as the numerator's name", () => {
    expect(normalizeNumeratorType("AMA")).toBe("ama");
    expect(normalizeNumeratorType(" csen_member ")).toBe("csen_member");
  });

  it("rejects anything that is not a card type", () => {
    expectError(
      () => normalizeNumeratorType("tessera"),
      "Tipo tessera non valido: usa csen_member, csen_technician, ama.",
    );
    expectError(
      () => normalizeNumeratorType(null),
      "Tipo tessera non valido: usa csen_member, csen_technician, ama.",
    );
  });
});

describe("normalizeNumeratorValue", () => {
  it("accepts a whole number from a number or from a form string", () => {
    expect(normalizeNumeratorValue(1)).toBe(1);
    expect(normalizeNumeratorValue(42)).toBe(42);
    expect(normalizeNumeratorValue("42")).toBe(42);
    expect(normalizeNumeratorValue(" 7 ")).toBe(7);
    expect(normalizeNumeratorValue(9_999_999)).toBe(9_999_999);
  });

  it.each([null, undefined, ""])("rejects %j as missing", (value) => {
    expectError(() => normalizeNumeratorValue(value), "Indica il valore del numeratore.");
  });

  it("rejects text and fractions instead of rounding them", () => {
    expectError(
      () => normalizeNumeratorValue("abc"),
      "Il valore del numeratore deve essere un numero intero.",
    );
    expectError(
      () => normalizeNumeratorValue(12.5),
      "Il valore del numeratore deve essere un numero intero.",
    );
  });

  it("rejects values below the minimum and above the maximum", () => {
    expectError(() => normalizeNumeratorValue(0), "Il valore del numeratore deve essere almeno 1.");
    expectError(() => normalizeNumeratorValue(-3), "Il valore del numeratore deve essere almeno 1.");
    expectError(
      () => normalizeNumeratorValue(10_000_000),
      "Il valore del numeratore non può superare 9999999.",
    );
  });
});

describe("planCardNumber", () => {
  it("keeps a hand-typed number when the card type has no numerator", () => {
    expect(planCardNumber("2262905", null)).toEqual({ cardNumber: "2262905", consume: false });
    expect(planCardNumber(null, null)).toEqual({ cardNumber: null, consume: false });
  });

  it("assigns the next number when the caller omits it", () => {
    expect(planCardNumber(null, 42)).toEqual({ cardNumber: "42", consume: true });
  });

  it("consumes the series when the supplied number is the next one", () => {
    expect(planCardNumber("42", 42)).toEqual({ cardNumber: "42", consume: true });
  });

  it("keeps a different number and leaves the series untouched", () => {
    expect(planCardNumber("43", 42)).toEqual({ cardNumber: "43", consume: false });
    expect(planCardNumber("A-12", 42)).toEqual({ cardNumber: "A-12", consume: false });
  });
});

describe("assertTypeFreeOfNumerator", () => {
  it("allows the first active numerator for a card type", () => {
    expect(() => assertTypeFreeOfNumerator(false)).not.toThrow();
  });

  it("refuses a second active numerator for the same card type", () => {
    expectError(() => assertTypeFreeOfNumerator(true), NUMERATOR_TYPE_TAKEN);
  });
});

describe("assertNumeratorEditable", () => {
  it("allows an active numerator", () => {
    expect(() => assertNumeratorEditable(null)).not.toThrow();
  });

  it("refuses an archived numerator until it is restored", () => {
    expectError(() => assertNumeratorEditable("2026-05-01T10:00:00.000Z"), NUMERATOR_ARCHIVED);
  });
});

describe("assertNumeratorArchived", () => {
  it("refuses to restore a numerator that is active", () => {
    expectError(() => assertNumeratorArchived(null), NUMERATOR_NOT_ARCHIVED);
  });

  it("accepts an archived numerator", () => {
    expect(() => assertNumeratorArchived("2026-05-01T10:00:00.000Z")).not.toThrow();
  });
});

describe("assertNumeratorRestorable", () => {
  it("accepts the restore when the card type has no active numerator", () => {
    expect(() => assertNumeratorRestorable(null, "id-1")).not.toThrow();
  });

  it("accepts the restore of the active row itself", () => {
    expect(() => assertNumeratorRestorable("id-1", "id-1")).not.toThrow();
  });

  it("refuses the restore while another numerator is active for that card type", () => {
    expectError(() => assertNumeratorRestorable("id-2", "id-1"), NUMERATOR_RESTORE_CONFLICT);
  });
});
