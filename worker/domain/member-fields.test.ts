import { describe, expect, it } from "vitest";
import {
  CARD_TIERS,
  CARD_TIER_LABELS,
  CARD_TYPES,
  CARD_TYPE_LABELS,
  COMPLETION_FIELDS,
  COMPLETION_FIELD_LABELS,
  EXPIRING_WINDOW_DAYS,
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

  it("keeps the expiring window at 30 days", () => {
    expect(EXPIRING_WINDOW_DAYS).toBe(30);
  });

  it("labels every completion field", () => {
    expectVocabulary(COMPLETION_FIELDS, COMPLETION_FIELD_LABELS);
  });
});
