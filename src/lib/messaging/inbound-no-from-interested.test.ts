import { beforeEach, describe, expect, it, vi } from "vitest";

import { ALL_OFF, type RoutingV2Flags } from "@/lib/sms-classification/routing-v2/flags";

const h = vi.hoisted(() => ({ flags: vi.fn(), demote: vi.fn(), newer: vi.fn(), reportError: vi.fn() }));
vi.mock("@/lib/sms-classification/routing-v2/flags", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/sms-classification/routing-v2/flags")>()),
  readRoutingV2FlagsResult: h.flags,
}));
vi.mock("@/lib/sms-classification/routing-v2/yes-interested", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/sms-classification/routing-v2/yes-interested")>()),
  demoteInterestedOnNo: h.demote,
  newerInboundExists: h.newer,
}));
vi.mock("@/lib/errors/report", () => ({ reportError: h.reportError }));

import { demoteInterestedAfterKeywordExit, keywordExitDemotesInterested } from "./inbound";

const PROPERTY = "11111111-1111-4111-8111-111111111111";
const ON: RoutingV2Flags = { ...ALL_OFF, questions_live: true, yes_interested: true, canaryPropertyIds: new Set([PROPERTY]) };
const input = { orgId: "org1", propertyId: PROPERTY, inboundMessageId: "in1", reason: "stop_keyword" };

beforeEach(() => {
  for (const f of [h.flags, h.demote, h.newer, h.reportError]) f.mockReset();
  h.newer.mockResolvedValue("no");
  h.flags.mockResolvedValue({ ok: true, flags: ON });
  h.demote.mockResolvedValue({ kind: "moved", from: "interested" });
});

describe("keyword exits: a later no moves Interested back to Prospect", () => {
  it("only the stop, DNC and wrong-number keyword gates demote", () => {
    for (const g of ["stop_keyword", "dnc_keyword", "wrong_number_keyword"]) expect(keywordExitDemotesInterested(g)).toBe(true);
    for (const g of ["help_keyword", "keyword_hold", "other", ""]) expect(keywordExitDemotesInterested(g)).toBe(false);
  });

  it("demotes when the yes_interested slice is on", async () => {
    await demoteInterestedAfterKeywordExit({} as never, input);
    expect(h.flags).toHaveBeenCalledWith(expect.anything(), "org1");
    expect(h.demote).toHaveBeenCalledExactlyOnceWith(expect.anything(), { propertyId: PROPERTY, inboundMessageId: "in1", reason: "stop_keyword" });
  });

  it.each([
    ["flag off", { ok: true, flags: { ...ON, yes_interested: false } }],
    ["questions_live off", { ok: true, flags: { ...ON, questions_live: false } }],
    ["not eligible", { ok: true, flags: { ...ON, canaryPropertyIds: new Set() } }],
    ["flags unreadable", { ok: false }],
  ])("does nothing when %s", async (_label, flags) => {
    h.flags.mockResolvedValue(flags);
    await demoteInterestedAfterKeywordExit({} as never, input);
    expect(h.demote).not.toHaveBeenCalled();
  });

  it.each(["yes", "error"])("skips when the newer-inbound check is %s (fail closed)", async (newer) => {
    h.newer.mockResolvedValue(newer);
    await demoteInterestedAfterKeywordExit({} as never, input);
    expect(h.newer).toHaveBeenCalledWith(expect.anything(), PROPERTY, "in1");
    expect(h.demote).not.toHaveBeenCalled();
  });

  it("never throws", async () => {
    h.flags.mockRejectedValue(new Error("down"));
    await expect(demoteInterestedAfterKeywordExit({} as never, input)).resolves.toBeUndefined();
    expect(h.reportError).toHaveBeenCalledOnce();
  });
});
