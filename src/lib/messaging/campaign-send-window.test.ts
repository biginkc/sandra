import { describe, expect, it } from "vitest";

import { checkCampaignSendWindow } from "./campaign-send-window";
import { checkQuietHours } from "./quiet-hours";

describe("checkCampaignSendWindow", () => {
  // June: Eastern = UTC-4, Central = UTC-5. January: UTC-5 / UTC-6.
  it.each([
    ["OH", "2026-06-15T13:59:59Z", "09:59", false],
    ["OH", "2026-06-15T14:00:00Z", "10:00", true],
    ["OH", "2026-06-15T22:59:59Z", "18:59", true],
    ["OH", "2026-06-15T23:00:00Z", "19:00", false],
    ["MO", "2026-06-15T14:59:59Z", "09:59", false],
    ["MO", "2026-06-15T15:00:00Z", "10:00", true],
    ["MO", "2026-06-15T23:59:59Z", "18:59", true],
    ["MO", "2026-06-16T00:00:00Z", "19:00", false],
    ["OH", "2026-01-15T15:00:00Z", "10:00", true],
    ["MO", "2026-01-15T15:59:00Z", "09:59", false],
  ])("%s at %s (%s local) → open: %s", (state, now, localTime, open) => {
    expect(checkCampaignSendWindow(state, new Date(now))).toMatchObject({
      ok: open,
      localTime,
    });
  });

  it("fails closed on an unknown state", () => {
    expect(checkCampaignSendWindow(null, new Date("2026-06-15T17:00:00Z"))).toMatchObject({
      ok: false,
      reason: "unknown_state",
    });
  });

  it.each(["2026-06-15T13:30:00Z", "2026-06-16T01:30:00Z"])(
    "leaves the normal window open at 08:30 / 20:30 Central (%s)",
    (now) => {
      expect(checkQuietHours("MO", new Date(now)).ok).toBe(true);
      expect(checkCampaignSendWindow("MO", new Date(now)).ok).toBe(false);
    },
  );
});
