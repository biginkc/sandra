import { describe, expect, it } from "vitest";

import { isDncSuppressionIncomplete } from "./dnc-suppression";

const done = {
  outreachDispo: "dnc",
  hasContact: true,
  contactBlocked: true,
  smsConsentState: "opted_out",
  hasLiveDrip: false,
};

describe("isDncSuppressionIncomplete", () => {
  it("is false when every suppression step finished", () => {
    expect(isDncSuppressionIncomplete(done)).toBe(false);
  });
  it("is false for non-dnc or contactless properties", () => {
    expect(isDncSuppressionIncomplete({ ...done, outreachDispo: "opted_out", contactBlocked: false })).toBe(false);
    expect(isDncSuppressionIncomplete({ ...done, hasContact: false, contactBlocked: false })).toBe(false);
  });
  it.each([
    ["contact not opted out", { contactBlocked: false }],
    ["no opt-out consent event", { smsConsentState: "no_consent" }],
    ["consent read failed", { smsConsentState: null }],
    ["a drip is still live", { hasLiveDrip: true }],
  ])("is true when %s", (_label, patch) => {
    expect(isDncSuppressionIncomplete({ ...done, ...patch })).toBe(true);
  });
});
