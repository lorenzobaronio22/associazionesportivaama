import { describe, expect, it } from "vite-plus/test";
import {
  CONTRIBUTION_KINDS,
  CONTRIBUTION_KIND_LABELS,
  ISSUERS,
  ISSUER_LABELS,
  SERVICE_CATEGORIES,
  SERVICE_CATEGORY_LABELS,
  VAT_REGIMES,
  VAT_REGIME_LABELS,
  VAT_UNDETERMINED_LABEL,
  vatRegimeLabel,
} from "./catalog-fields";

/**
 * Same contract as the member vocabulary: every stored key needs Italian copy
 * and the label maps may not keep leftovers.
 */
function expectVocabulary<T extends string>(values: readonly T[], labels: Record<T, string>): void {
  for (const value of values) {
    expect(labels[value]?.trim(), `${value} needs a non-empty label`).toBeTruthy();
  }
  expect(Object.keys(labels).sort()).toEqual([...values].sort());
}

describe("catalogue vocabulary", () => {
  it("labels every service category", () => {
    expectVocabulary(SERVICE_CATEGORIES, SERVICE_CATEGORY_LABELS);
    expect(SERVICE_CATEGORY_LABELS.team_building).toBe("Team building");
  });

  it("labels every issuer", () => {
    expectVocabulary(ISSUERS, ISSUER_LABELS);
    expect(ISSUER_LABELS.csen).toBe("CSEN");
  });

  it("labels every contribution kind", () => {
    expectVocabulary(CONTRIBUTION_KINDS, CONTRIBUTION_KIND_LABELS);
    expect(CONTRIBUTION_KIND_LABELS.free).toBe("Gratuito");
  });

  it("labels every VAT regime", () => {
    expectVocabulary(VAT_REGIMES, VAT_REGIME_LABELS);
    expect(VAT_REGIME_LABELS.not_subject).toBe("Fuori campo");
  });

  it("reads a missing regime as to be determined, never as an outcome", () => {
    expect(VAT_UNDETERMINED_LABEL).toBe("Da determinare");
    expect(vatRegimeLabel(null)).toBe(VAT_UNDETERMINED_LABEL);
    expect(vatRegimeLabel("taxable")).toBe("Imponibile");
  });
});
