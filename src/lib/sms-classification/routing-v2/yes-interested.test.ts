import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ recordLeadEvent: vi.fn(), reportError: vi.fn() }));
vi.mock("@/lib/events", () => ({ LEAD_EVENT_TYPES: { STATUS_CHANGED: "status_changed" }, recordLeadEvent: h.recordLeadEvent }));
vi.mock("@/lib/errors/report", () => ({ reportError: h.reportError }));

import { ALL_OFF, parseRoutingV2Flags, type RoutingV2Flags } from "./flags";
import type { StoredLiveEvidence } from "./live-dispatch";
import { APPROVED_REPLY_TEXTS } from "@/lib/ai-responder/approved-reply-texts";

import { demoteInterestedOnNo, newerInboundExists, noFromInterestedOutcomeDemotes, inboundNotAYesReason, isCheckBackReaction, isCheckBackText, isNoFromInterestedRoad, previousOutboundIsCheckBack, isYesInterestedDecision, isYesInterestedRoad, promoteYesToInterested, shouldPromoteYesToInterested, storedMainRoad, storedSaidNotInterested } from "./yes-interested";

const PROPERTY = "11111111-1111-4111-8111-111111111111";
const YES = ["book_appointment", "reaction+book_appointment", "driving_reply+book_appointment", "ALERT_call_me", "price_check", "ALERT_reason_to_sell"];
const ON: RoutingV2Flags = { ...ALL_OFF, questions_live: true, yes_interested: true, canaryPropertyIds: new Set([PROPERTY]) };

type Haiku = NonNullable<StoredLiveEvidence["haiku"]>;
const haiku = (finalRoad: string | null): Haiku =>
  ({ final_road: finalRoad, final_by: "haiku", hold: false, alert: null, failure_reason: null }) as Haiku;
const ev = (road: string, priceOutcome: string | null = null, jevRoad: string | null = road, h: Haiku | null = null, notInterested: number | null = 0.02) =>
  ({ road, price_outcome: priceOutcome, jev_road: jevRoad, haiku: h, probabilities: notInterested === null ? null : { not_interested: notInterested } });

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
    const yes = ev("book_appointment");
    expect(shouldPromoteYesToInterested(ON, PROPERTY, yes)).toBe(true);
    expect(shouldPromoteYesToInterested({ ...ON, yes_interested: false }, PROPERTY, yes)).toBe(false);
    expect(shouldPromoteYesToInterested({ ...ON, questions_live: false }, PROPERTY, yes)).toBe(false);
    expect(shouldPromoteYesToInterested({ ...ON, canaryPropertyIds: new Set() }, PROPERTY, yes)).toBe(false);
    expect(shouldPromoteYesToInterested(ON, PROPERTY, ev("who_reply_drip"))).toBe(false);
  });
  it("a named price promotes only on a fair price check or a yes to the repairs follow-up", () => {
    expect(shouldPromoteYesToInterested(ON, PROPERTY, ev("price_check", "fair"))).toBe(true);
    expect(shouldPromoteYesToInterested({ ...ON, yes_interested: false }, PROPERTY, ev("price_check", "fair"))).toBe(false);
    expect(shouldPromoteYesToInterested(ON, PROPERTY, ev("price_check", "too_high"))).toBe(false);
    expect(shouldPromoteYesToInterested(ON, PROPERTY, ev("price_check", "follow_up_yes", null))).toBe(true);
    expect(shouldPromoteYesToInterested(ON, PROPERTY, ev("price_check", "follow_up_yes", "ALERT_reason_to_sell"))).toBe(true);
  });
  it("a no that mentions repairs (follow-up overrode a no-type road) never promotes", () => {
    expect(shouldPromoteYesToInterested(ON, PROPERTY, ev("price_check", "follow_up_yes", "not_interested_drip"))).toBe(false);
    // The second opinion's final road is the seller's own road when it ran.
    expect(shouldPromoteYesToInterested(ON, PROPERTY, ev("price_check", "follow_up_yes", null, haiku("not_interested_drip")))).toBe(false);
    expect(shouldPromoteYesToInterested(ON, PROPERTY, ev("price_check", "follow_up_yes", "not_interested_drip", haiku("book_appointment")))).toBe(true);
    // An unsure second opinion leaves Jev's road in charge, exactly as the classifier does.
    expect(shouldPromoteYesToInterested(ON, PROPERTY, ev("price_check", "follow_up_yes", null, haiku("ALERT_haiku_unsure")))).toBe(true);
    expect(shouldPromoteYesToInterested(ON, PROPERTY, ev("price_check", "follow_up_yes", "maybe_later_drip", haiku("ALERT_haiku_unsure")))).toBe(false);
  });
});

describe("a decline in the same reply (price signals outrank not_interested)", () => {
  it("\"not interested, I said 178k, it needs a roof anyway\" (main road price_check) never promotes on follow_up_yes", () => {
    expect(shouldPromoteYesToInterested(ON, PROPERTY, ev("price_check", "follow_up_yes", "price_check", null, 0.95))).toBe(false);
    expect(shouldPromoteYesToInterested(ON, PROPERTY, ev("price_check", "follow_up_yes", "ALERT_reason_to_sell", null, 0.6))).toBe(false);
    expect(shouldPromoteYesToInterested(ON, PROPERTY, ev("price_check", "follow_up_yes", null, null, 0.95))).toBe(false);
    expect(shouldPromoteYesToInterested(ON, PROPERTY, ev("price_check", "follow_up_yes", "price_check", null, 0.59))).toBe(true);
  });
  it("fails closed when the recorded probabilities are missing or invalid", () => {
    expect(shouldPromoteYesToInterested(ON, PROPERTY, ev("price_check", "follow_up_yes", null, null, null))).toBe(false);
    expect(shouldPromoteYesToInterested(ON, PROPERTY, { road: "price_check", price_outcome: "follow_up_yes", jev_road: null, haiku: null })).toBe(false);
    expect(shouldPromoteYesToInterested(ON, PROPERTY, { road: "price_check", price_outcome: "follow_up_yes", jev_road: null, haiku: null, probabilities: { not_interested: Number.NaN } })).toBe(false);
  });
  it("fair and the non-price yes roads do not read it", () => {
    expect(shouldPromoteYesToInterested(ON, PROPERTY, ev("price_check", "fair", "price_check", null, null))).toBe(true);
    expect(shouldPromoteYesToInterested(ON, PROPERTY, ev("book_appointment", null, "book_appointment", null, null))).toBe(true);
  });
  it("storedSaidNotInterested: true at the cutoff, false under it, undefined when unknown", () => {
    expect(storedSaidNotInterested({ probabilities: { not_interested: 0.6 } })).toBe(true);
    expect(storedSaidNotInterested({ probabilities: { not_interested: 0.59 } })).toBe(false);
    for (const probabilities of [undefined, null, {}, { not_interested: "0.1" }, { not_interested: -0.1 }, { not_interested: 1.5 }, { not_interested: Number.NaN }]) {
      expect(storedSaidNotInterested({ probabilities } as never)).toBeUndefined();
    }
  });
});

describe("storedMainRoad", () => {
  it("is Jev's road when the second opinion did not run (null = no main road)", () => {
    expect(storedMainRoad({ jev_road: "maybe_later_drip", haiku: null })).toBe("maybe_later_drip");
    expect(storedMainRoad({ jev_road: null, haiku: null })).toBeNull();
  });
  it("is the second opinion's final road when it ran", () => {
    expect(storedMainRoad({ jev_road: "book_appointment", haiku: haiku("not_interested_drip") })).toBe("not_interested_drip");
    expect(storedMainRoad({ jev_road: "book_appointment", haiku: haiku(null) })).toBeNull();
  });
  it("falls back to Jev's road when the second opinion was unsure", () => {
    expect(storedMainRoad({ jev_road: null, haiku: haiku("ALERT_haiku_unsure") })).toBeNull();
    expect(storedMainRoad({ jev_road: "maybe_later_drip", haiku: haiku("ALERT_haiku_unsure") })).toBe("maybe_later_drip");
  });
  it("is unknown (undefined) when the second opinion held or failed, or the row lacks the column", () => {
    expect(storedMainRoad({ jev_road: null, haiku: { ...haiku(null), hold: true } })).toBeUndefined();
    expect(storedMainRoad({ jev_road: null, haiku: { ...haiku(null), final_by: "haiku_failed" } })).toBeUndefined();
    expect(storedMainRoad({ haiku: null } as never)).toBeUndefined();
    expect(storedMainRoad({ jev_road: null, haiku: { hold: false, final_by: "jev" } } as never)).toBeUndefined();
  });
});

describe("isYesInterestedDecision", () => {
  it("price_check + fair is a yes whatever the main road", () => {
    for (const main of [null, undefined, "price_check", "not_interested_drip"]) expect(isYesInterestedDecision("price_check", "fair", main, false)).toBe(true);
  });
  it.each([null, ...YES])("price_check + follow_up_yes is a yes when the seller's own road was %s", (main) =>
    expect(isYesInterestedDecision("price_check", "follow_up_yes", main, false)).toBe(true));
  it.each(["not_interested_drip", "maybe_later_drip", "listed_drip", "ALERT_said_theyll_call", "who_reply_drip", "confirmed_owner_drip", "stop", "wrong_number_close", "", undefined])(
    "price_check + follow_up_yes is not a yes when the seller's own road was %s", (main) =>
      expect(isYesInterestedDecision("price_check", "follow_up_yes", main as string | undefined, false)).toBe(false));
  it.each([true, undefined])("price_check + follow_up_yes is not a yes when the same reply declined (%s)", (said) => {
    expect(isYesInterestedDecision("price_check", "follow_up_yes", null, said)).toBe(false);
    expect(isYesInterestedDecision("price_check", "follow_up_yes", "price_check", said)).toBe(false);
    expect(isYesInterestedDecision("price_check", "fair", "price_check", said)).toBe(true);
    expect(isYesInterestedDecision("book_appointment", null, null, said)).toBe(true);
  });
  it.each(["too_high", "no_single_amount", "no_value", "flag_off", "no_repairs", "other", "unavailable", "listed", "land_price", "commercial", "asked_offer_no_amount", "FAIR", "follow_up_yes ", "", null, undefined])(
    "price_check + %s is not a yes", (outcome) => expect(isYesInterestedDecision("price_check", outcome as string | null | undefined, null, false)).toBe(false));
  it.each(YES.filter((r) => r !== "price_check"))("%s is a yes whatever the price result or main road", (road) => {
    expect(isYesInterestedDecision(road, null, undefined, false)).toBe(true);
    expect(isYesInterestedDecision(road, "too_high", "not_interested_drip", false)).toBe(true);
    expect(isYesInterestedDecision(road, "asked_offer_no_amount", null, false)).toBe(true);
  });
  it.each(["who_reply_drip", "ALERT_land_price", null, undefined])("%s is never a yes, even with fair", (road) =>
    expect(isYesInterestedDecision(road as string | null | undefined, "fair", null, false)).toBe(false));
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

const NI = APPROVED_REPLY_TEXTS.not_interested;
const NURTURE = APPROVED_REPLY_TEXTS.nurture;

describe("check-back answers and Dislikes are not a yes (owner decision 2026-12-06)", () => {
  it.each([
    `Liked “${NI.slice(0, 60)}…”`,
    `Liked “${NI.slice(0, 60)}…`,
    `Liked "${NI.slice(0, 40)}..."`,
    `Loved '${NI}'`,
    `Emphasized “${NURTURE}”`,
    `Liked “${NI.slice(0, 30).replace(/ /g, "  ")}…”`,
  ])("a reaction to a check-back text: %s", (body) => {
    expect(isCheckBackReaction(body)).toBe(true);
    expect(inboundNotAYesReason(body)).toBe("check_back_answer");
  });

  it.each([
    "Liked “synthetic other outbound text one”",
    `Liked “${NI.slice(0, 15)}…”`,
    `Liked “${NI.slice(0, 40)}xyz…”`,
    `Sure ${NI}`,
    "Yes please call me",
  ])("not a check-back reaction: %s", (body) => {
    expect(isCheckBackReaction(body)).toBe(false);
    expect(inboundNotAYesReason(body)).toBeNull();
  });

  it.each([
    "Disliked “synthetic other outbound text two”",
    `Disliked “${NI.slice(0, 60)}…”`,
    "disliked 'synthetic other outbound text'",
  ])("a Dislike never promotes: %s", (body) => expect(inboundNotAYesReason(body)).toBe("disliked_reaction"));

  it("previous outbound equality is whitespace-normalised and only for the check-back texts", () => {
    expect(isCheckBackText(NI)).toBe(true);
    expect(isCheckBackText(NURTURE)).toBe(true);
    expect(isCheckBackText(`  ${NI.replace(/ /g, "\n ")}  `)).toBe(true);
    expect(isCheckBackText(APPROVED_REPLY_TEXTS.wrong_number)).toBe(false);
    expect(isCheckBackText(NI.slice(0, 60))).toBe(false);
    expect(isCheckBackText(null)).toBe(false);
  });
});

function fakeMessages(opts: { inbound?: { created_at: string } | null; prev?: { body: string } | null; inboundError?: boolean; prevError?: boolean }) {
  const calls: Array<Array<[string, unknown]>> = [];
  const client = {
    from: () => {
      const ops: Array<[string, unknown]> = [];
      calls.push(ops);
      const c: Record<string, unknown> = {};
      for (const m of ["select", "eq", "not", "lt", "order", "limit"]) c[m] = (...a: unknown[]) => { ops.push([m, a]); return c; };
      c.maybeSingle = async () => {
        const isInbound = calls.length === 1;
        if (isInbound) return opts.inboundError ? { data: null, error: { message: "boom" } } : { data: opts.inbound === undefined ? { created_at: "2026-12-01T00:00:00Z" } : opts.inbound, error: null };
        return opts.prevError ? { data: null, error: { message: "boom" } } : { data: opts.prev ?? null, error: null };
      };
      return c;
    },
  };
  return { client: client as never, calls };
}

describe("previousOutboundIsCheckBack", () => {
  beforeEach(() => { h.reportError.mockReset(); });

  it.each([NI, NURTURE])("true when the previous outbound is a check-back text", async (body) => {
    const { client, calls } = fakeMessages({ prev: { body } });
    expect(await previousOutboundIsCheckBack(client, { propertyId: PROPERTY, inboundMessageId: "in1" })).toBe(true);
    expect(calls[1]).toEqual(expect.arrayContaining([
      ["eq", ["property_id", PROPERTY]], ["eq", ["channel", "sms"]], ["eq", ["direction", "outbound"]],
      ["not", ["sent_at", "is", null]], ["lt", ["sent_at", "2026-12-01T00:00:00Z"]], ["order", ["sent_at", { ascending: false }]], ["limit", [1]],
    ]));
  });

  it("false for another outbound or none", async () => {
    expect(await previousOutboundIsCheckBack(fakeMessages({ prev: { body: "synthetic other outbound text" } }).client, { propertyId: PROPERTY, inboundMessageId: "in1" })).toBe(false);
    expect(await previousOutboundIsCheckBack(fakeMessages({ prev: null }).client, { propertyId: PROPERTY, inboundMessageId: "in1" })).toBe(false);
  });

  it.each([{ inboundError: true }, { prevError: true }, { inbound: null }])("fails closed and reports on %j", async (o) => {
    expect(await previousOutboundIsCheckBack(fakeMessages(o).client, { propertyId: PROPERTY, inboundMessageId: "in1" })).toBe("error");
    expect(h.reportError).toHaveBeenCalledTimes(1);
  });
});

describe("demoteInterestedOnNo", () => {
  beforeEach(() => { h.recordLeadEvent.mockReset(); h.reportError.mockReset(); });
  const run = (client: never) => demoteInterestedOnNo(client, { propertyId: PROPERTY, inboundMessageId: "in1", reason: "routing_v2:stop" });

  it("roads", () => {
    for (const r of ["not_interested_drip", "stop", "wrong_number_close"]) expect(isNoFromInterestedRoad(r)).toBe(true);
    for (const r of ["maybe_later_drip", "book_appointment", "not_interested", null, undefined]) expect(isNoFromInterestedRoad(r)).toBe(false);
  });

  it("moves interested to prospect with a CAS and one event with a source id", async () => {
    const { client, updates } = fake({ status: "interested", is_dnc_locked: false });
    expect(await run(client)).toEqual({ kind: "moved", from: "interested" });
    expect(updates).toHaveLength(1);
    expect(updates[0].patch).toMatchObject({ status: "prospect" });
    expect(updates[0].filters).toEqual([["id", PROPERTY], ["status", "interested"], ["is_dnc_locked", false]]);
    expect(h.recordLeadEvent).toHaveBeenCalledExactlyOnceWith({
      propertyId: PROPERTY, eventType: "status_changed", actorType: "system",
      payload: { from: "interested", to: "prospect", reason: "routing_v2:stop" }, sourceType: "routing_v2_no_from_interested", sourceId: "in1",
    });
  });

  it.each(["prospect", "new_lead", "contacted", "offer_sent", "under_contract", "closed", "dead"])("leaves %s alone (a replay is a skip)", async (status) => {
    const { client, updates } = fake({ status, is_dnc_locked: false });
    expect(await run(client)).toEqual({ kind: "skipped", reason: "not_interested_status" });
    expect(updates).toHaveLength(0);
    expect(h.recordLeadEvent).not.toHaveBeenCalled();
  });

  it("skips a DNC-locked row without writing", async () => {
    const { client, updates } = fake({ status: "interested", is_dnc_locked: true });
    expect(await run(client)).toEqual({ kind: "skipped", reason: "dnc_locked" });
    expect(updates).toHaveLength(0);
    expect(h.recordLeadEvent).not.toHaveBeenCalled();
  });

  it("only committed no outcomes demote", () => {
    const o = (outcome: string) => ({ outcome });
    expect(noFromInterestedOutcomeDemotes("not_interested_drip", o("auto_closed"))).toBe(true);
    expect(noFromInterestedOutcomeDemotes("wrong_number_close", o("auto_closed"))).toBe(true);
    expect(noFromInterestedOutcomeDemotes("stop", o("opted_out"))).toBe(true);
    expect(noFromInterestedOutcomeDemotes("stop", o("escalated"))).toBe(true);
    for (const x of ["skipped", "retry", "escalated", "opted_out"]) {
      expect(noFromInterestedOutcomeDemotes("not_interested_drip", o(x))).toBe(false);
      expect(noFromInterestedOutcomeDemotes("wrong_number_close", o(x))).toBe(false);
    }
    for (const x of ["skipped", "retry", "auto_closed"]) expect(noFromInterestedOutcomeDemotes("stop", o(x))).toBe(false);
    expect(noFromInterestedOutcomeDemotes("book_appointment", o("auto_closed"))).toBe(false);
  });

  it("not found", async () => {
    expect(await run(fake(null).client)).toEqual({ kind: "skipped", reason: "not_found" });
  });

  it("lost CAS race: no event", async () => {
    expect(await run(fake({ status: "interested", is_dnc_locked: false }, { moved: false }).client)).toEqual({ kind: "skipped", reason: "lost_race" });
    expect(h.recordLeadEvent).not.toHaveBeenCalled();
  });

  it("errors are reported and swallowed", async () => {
    expect(await run(fake({ status: "interested", is_dnc_locked: false }, { updateError: true }).client)).toEqual({ kind: "error" });
    h.recordLeadEvent.mockRejectedValueOnce(new Error("ledger down"));
    expect(await run(fake({ status: "interested", is_dnc_locked: false }).client)).toEqual({ kind: "error" });
    expect(h.reportError).toHaveBeenCalledTimes(2);
  });
});

describe("newerInboundExists (shared fail-closed freshness check)", () => {
  function db(opts: { me?: { created_at: string } | null; meError?: boolean; newer?: Array<{ id: string; created_at: string }>; newerError?: boolean }) {
    let n = 0;
    return {
      from: () => {
        n += 1;
        const first = n === 1;
        const c: Record<string, unknown> = {};
        for (const m of ["select", "eq", "gte", "neq", "limit"]) c[m] = () => c;
        c.maybeSingle = async () => (opts.meError ? { data: null, error: { message: "boom" } } : { data: opts.me === undefined ? { created_at: "2026-12-01T00:00:00Z" } : opts.me, error: null });
        c.then = (res: (v: unknown) => unknown) => res(first ? null : opts.newerError ? { data: null, error: { message: "boom" } } : { data: opts.newer ?? [], error: null });
        return c;
      },
    } as never;
  }
  it("no newer inbound = no", async () => expect(await newerInboundExists(db({}), PROPERTY, "in1")).toBe("no"));
  it("a later inbound = yes", async () =>
    expect(await newerInboundExists(db({ newer: [{ id: "in2", created_at: "2026-12-01T00:01:00Z" }] }), PROPERTY, "in1")).toBe("yes"));
  it.each([{ meError: true }, { me: null }, { newerError: true }])("unknown = error (%j)", async (o) =>
    expect(await newerInboundExists(db(o), PROPERTY, "in1")).toBe("error"));
});
