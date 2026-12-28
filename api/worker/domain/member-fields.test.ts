import { describe, expect, it } from "vite-plus/test";
import {
  CARD_TIERS,
  CARD_TIER_LABELS,
  CARD_TYPES,
  CARD_TYPE_LABELS,
  COMPLETION_FIELDS,
  COMPLETION_FIELD_LABELS,
  DEFAULT_RUOLO,
  DEFAULT_STATUS,
  MEMBER_STATUSES,
  RENEWAL_STATES,
  RENEWAL_STATE_LABELS,
  RUOLI,
  RUOLO_LABELS,
  STATUS_LABELS,
} from "./member-fields";

/**
 * Every stored key needs Italian copy and the label maps need no leftovers:
 * this is the check that catches "someone added a ruolo and forgot the label".
 */
function expectVocabulary<T extends string>(values: readonly T[], labels: Record<T, string>): void {
  for (const value of values) {
    expect(labels[value]?.trim(), `${value} needs a non-empty label`).toBeTruthy();
  }
  expect(Object.keys(labels).sort()).toEqual([...values].sort());
}

describe("member vocabulary", () => {
  it("labels every ruolo", () => {
    expectVocabulary(RUOLI, RUOLO_LABELS);
  });

  it("labels every status", () => {
    expectVocabulary(MEMBER_STATUSES, STATUS_LABELS);
  });

  it("labels every card type", () => {
    expectVocabulary(CARD_TYPES, CARD_TYPE_LABELS);
  });

  it("labels every card tier", () => {
    expectVocabulary(CARD_TIERS, CARD_TIER_LABELS);
  });

  it("labels every renewal state", () => {
    expectVocabulary(RENEWAL_STATES, RENEWAL_STATE_LABELS);
  });

  it("labels every completion field", () => {
    expectVocabulary(COMPLETION_FIELDS, COMPLETION_FIELD_LABELS);
  });

  /** A default outside its vocabulary would only fail at runtime, on a create. */
  it("keeps each default inside its vocabulary", () => {
    expect(RUOLI).toContain(DEFAULT_RUOLO);
    expect(MEMBER_STATUSES).toContain(DEFAULT_STATUS);
  });
});
