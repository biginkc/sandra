import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ recordLeadEvent: vi.fn(), reportError: vi.fn() }));
vi.mock("@/lib/events", () => ({ LEAD_EVENT_TYPES: { STATUS_CHANGED: "status_changed" }, recordLeadEvent: h.recordLeadEvent }));
vi.mock("@/lib/errors/report", () => ({ reportError: h.reportError }));

import { ALL_OFF, parseRoutingV2Flags, type RoutingV2Flags } from "./flags";
import { isYesInterestedDecision, isYesInterestedRoad, promoteYesToInterested, shouldPromoteYesToInterested } from "./yes-interested";

const PROPERTY = "11111111-1111-4111-8111-111111111111";
const YES = ["book_appointment", "reaction+book_appointment", "driving_reply+book_appointment", "ALERT_call_me", "price_check", "ALERT_reason_to_sell"];
const ON: RoutingV2Flags = { ...ALL_OFF, questions_live: true, yes_interested: true, canaryPropertyIds: new Set([PROPERTY]) };

describe("isYesInterestedRoad", () => {
  it.each(YES)("%s is a yes", (road) => expect(isYesInterestedRoad(road)).toBe(true));
  it.each(["who_reply_drip", "ALERT_time_picked", "not_interested", "book_appointment+x", "", null, undefined])("%s is not a yes", (road) =>
    expect(isYesInterestedRoad(road as string | null | undefined)).toBe(false));
});

describe("yes_interested flag", () => {
  it("defaults off and parses only literal true", () => {
    expect(ALL_OFF.yes_interested).toBe(false);
    expect(parseRoutingV2Flags({}).yes_interested).toBe(false);
    expect(parseRoutingV2Flags({ yes_interested: "true" }).yes_interested).toBe(false);
    expect(parseRoutingV2Flags({ yes_interested: true }).yes_interested).toBe(true);
  });
  it("gates on questions_live, yes_interested, eligibility and road", () => {
    expect(shouldPromoteYesToInterested(ON, PROPERTY, "book_appointment", null)).toBe(true);
    expect(shouldPromoteYesToInterested({ ...ON, yes_interested: false }, PROPERTY, "book_appointment", null)).toBe(false);
    expect(shouldPromoteYesToInterested({ ...ON, questions_live: false }, PROPERTY, "book_appointment", null)).toBe(false);
    expect(shouldPromoteYesToInterested({ ...ON, canaryPropertyIds: new Set() }, PROPERTY, "book_appointment", null)).toBe(false);
    expect(shouldPromoteYesToInterested(ON, PROPERTY, "who_reply_drip", null)).toBe(false);
  });
  it("a named price promotes only on a fair price check or a yes to the repairs follow-up", () => {
    expect(shouldPromoteYesToInterested(ON, PROPERTY, "price_check", "fair")).toBe(true);
    expect(shouldPromoteYesToInterested(ON, PROPERTY, "price_check", "follow_up_yes")).toBe(true);
    expect(shouldPromoteYesToInterested({ ...ON, yes_interested: false }, PROPERTY, "price_check", "fair")).toBe(false);
    expect(shouldPromoteYesToInterested(ON, PROPERTY, "price_check", "too_high")).toBe(false);
  });
});

describe("isYesInterestedDecision", () => {
  it.each(["fair", "follow_up_yes"])("price_check + %s is a yes", (outcome) => expect(isYesInterestedDecision("price_check", outcome)).toBe(true));
  it.each(["too_high", "no_single_amount", "no_value", "flag_off", "no_repairs", "other", "unavailable", "listed", "land_price", "commercial", "asked_offer_no_amount", "FAIR", "follow_up_yes ", "", null, undefined])(
    "price_check + %s is not a yes", (outcome) => expect(isYesInterestedDecision("price_check", outcome as string | null | undefined)).toBe(false));
  it.each(YES.filter((r) => r !== "price_check"))("%s is a yes whatever the price result", (road) => {
    expect(isYesInterestedDecision(road, null)).toBe(true);
    expect(isYesInterestedDecision(road, "too_high")).toBe(true);
    expect(isYesInterestedDecision(road, "asked_offer_no_amount")).toBe(true);
  });
  it.each(["who_reply_drip", "ALERT_land_price", null, undefined])("%s is never a yes, even with fair", (road) =>
    expect(isYesInterestedDecision(road as string | null | undefined, "fair")).toBe(false));
});

function fake(row: { status: string; is_dnc_locked: boolean } | null, opts: { moved?: boolean; updateError?: boolean } = {}) {
  const updates: Array<{ patch: unknown; filters: Array<[string, unknown]> }> = [];
  const client = {
    from: () => {
      let patch: unknown = null;
      const filters: Array<[string, unknown]> = [];
      const c: Record<string, unknown> = {
        select: () => c,
        update: (p: unknown) => { patch = p; return c; },
        eq: (k: string, v: unknown) => { filters.push([k, v]); return c; },
        maybeSingle: async () => {
          if (patch) {
            updates.push({ patch, filters });
            if (opts.updateError) return { data: null, error: { message: "boom" } };
            return { data: opts.moved === false ? null : { id: PROPERTY }, error: null };
          }
          return { data: row, error: null };
        },
      };
      return c;
    },
  };
  return { client: client as never, updates };
}

describe("promoteYesToInterested", () => {
  beforeEach(() => { h.recordLeadEvent.mockReset(); h.reportError.mockReset(); });

  it.each(["prospect", "new_lead"])("moves %s to interested with a CAS and one event", async (status) => {
    const { client, updates } = fake({ status, is_dnc_locked: false });
    expect(await promoteYesToInterested(client, { propertyId: PROPERTY, inboundMessageId: "in1" })).toEqual({ kind: "moved", from: status });
    expect(updates).toHaveLength(1);
    expect(updates[0].patch).toMatchObject({ status: "interested" });
    expect(updates[0].filters).toEqual([["id", PROPERTY], ["status", status], ["is_dnc_locked", false]]);
    expect(h.recordLeadEvent).toHaveBeenCalledWith({
      propertyId: PROPERTY, eventType: "status_changed", actorType: "system",
      payload: { from: status, to: "interested" }, sourceType: "routing_v2_yes_interested", sourceId: "in1",
    });
  });

  it.each(["contacted", "interested", "offer_sent", "under_contract", "closed", "dead"])("never moves %s", async (status) => {
    const { client, updates } = fake({ status, is_dnc_locked: false });
    expect((await promoteYesToInterested(client, { propertyId: PROPERTY, inboundMessageId: "in1" })).kind).toBe("skipped");
    expect(updates).toHaveLength(0);
    expect(h.recordLeadEvent).not.toHaveBeenCalled();
  });

  it("skips a DNC-locked lead", async () => {
    const { client, updates } = fake({ status: "prospect", is_dnc_locked: true });
    expect(await promoteYesToInterested(client, { propertyId: PROPERTY, inboundMessageId: "in1" })).toEqual({ kind: "skipped", reason: "dnc_locked" });
    expect(updates).toHaveLength(0);
  });

  it("lost CAS race: no event", async () => {
    const { client } = fake({ status: "prospect", is_dnc_locked: false }, { moved: false });
    expect(await promoteYesToInterested(client, { propertyId: PROPERTY, inboundMessageId: "in1" })).toEqual({ kind: "skipped", reason: "lost_race" });
    expect(h.recordLeadEvent).not.toHaveBeenCalled();
  });

  it("an update error is reported and swallowed", async () => {
    const { client } = fake({ status: "prospect", is_dnc_locked: false }, { updateError: true });
    expect(await promoteYesToInterested(client, { propertyId: PROPERTY, inboundMessageId: "in1" })).toEqual({ kind: "error" });
    expect(h.reportError).toHaveBeenCalledTimes(1);
  });

  it("a throwing ledger write is swallowed too", async () => {
    h.recordLeadEvent.mockRejectedValueOnce(new Error("ledger down"));
    const { client } = fake({ status: "prospect", is_dnc_locked: false });
    expect(await promoteYesToInterested(client, { propertyId: PROPERTY, inboundMessageId: "in1" })).toEqual({ kind: "error" });
  });
});
