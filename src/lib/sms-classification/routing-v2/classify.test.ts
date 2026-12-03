import { describe, expect, it, vi } from "vitest";
import type { JevAskResult } from "../providers/jev-gateway";
import { OPT_OUT_PHRASES } from "@/lib/sequences/opt-out";
import { classifyV2, JevAttemptsError, type V2ClassificationDeps } from "./classify";
import { ALL_OFF, type RoutingV2Flags } from "./flags";
import { liveDecisionRow } from "./live-decisions";
import type { StoredLiveEvidence } from "./live-dispatch";
import { isAfterNotInterestedReply, isAfterRepairsReply } from "./price-check";
import { PROPERTY_TYPE_OPTIONS, REPAIRS_FOLLOW_UP_IDS, V2_QUESTION_IDS } from "./questions";
import { v2ReplyText } from "./reply-texts";
import { shouldPromoteYesToInterested } from "./yes-interested";
import { NUMBER_SOURCE_QUESTION, NUMBER_SOURCE_QUESTION_ID } from "../questions";

const propertyId = "11111111-1111-4111-8111-111111111111";
const flags: RoutingV2Flags = { ...ALL_OFF, questions_live: true, haiku: true, price_check: true, canaryPercent: 100 };
function fixture(overrides: Record<string, number> = {}) {
  const answers: NonNullable<JevAskResult["answers"]> = Object.fromEntries(
    [...V2_QUESTION_IDS, ...REPAIRS_FOLLOW_UP_IDS].map((key) => [key, { choice: "no", noul: overrides[key] ?? 0.01 }]),
  );
  answers.property_type = { choice: "residential", probabilities: Object.fromEntries(PROPERTY_TYPE_OPTIONS.map((key) => [key, key === "residential" ? 0.96 : 0.01])) };
  const deps: V2ClassificationDeps = {
    jev: vi.fn(async () => ({ answers, latencyMs: 20, model: "fixture" })),
    haiku: vi.fn(async () => ({ ok: true as const, option: "needs_person", confidence: 0.2 })),
    lookupValue: vi.fn(async () => ({ kind: "value" as const, value: 200000, source: "cache" as const })),
  };
  return { deps, input: { flags, propertyId, reply: "Okay", thread: [] } };
}

describe("number source in the same Jev call (existing approved question)", () => {
  it("asks the existing question verbatim (by reference) only when requested; shadow/replay requests unchanged", async () => {
    const { input, deps } = fixture({ text_only: 0.95 });
    await classifyV2(input, deps);
    const plain = (deps.jev as ReturnType<typeof vi.fn>).mock.calls[0]![0] as { questions: Record<string, unknown> };
    expect(NUMBER_SOURCE_QUESTION_ID in plain.questions).toBe(false);
    await classifyV2({ ...input, numberSourceQuestion: true }, deps);
    const live = (deps.jev as ReturnType<typeof vi.fn>).mock.calls[1]![0] as { questions: Record<string, unknown> };
    expect(live.questions[NUMBER_SOURCE_QUESTION_ID]).toBe(NUMBER_SOURCE_QUESTION);
  });
  it("\"yes\" replaces the road's reply with the approved number_source reply; one Jev call", async () => {
    const { input, deps } = fixture({ text_only: 0.95 });
    const answers = (await (deps.jev as unknown as () => Promise<JevAskResult>)()).answers!;
    answers[NUMBER_SOURCE_QUESTION_ID] = { choice: "yes", probabilities: { yes: 0.93, no: 0.07 } };
    (deps.jev as ReturnType<typeof vi.fn>).mockClear();
    const result = await classifyV2({ ...input, reply: "Text only. How did you get my number?", numberSourceQuestion: true }, deps);
    expect(result).toMatchObject({ kind: "decided", action: { road: "text_only_reply", steps: [{ kind: "reply", key: "number_source" }] } });
    expect(deps.jev).toHaveBeenCalledTimes(1);
  });
  it("\"no\" (or a road with no reply) leaves the action alone", async () => {
    const { input, deps } = fixture({ text_only: 0.95 });
    expect(await classifyV2({ ...input, numberSourceQuestion: true }, deps)).toMatchObject({ action: { steps: [{ kind: "reply", key: "text_only" }] } });
    const callMe = fixture({ asked_call: 0.95 });
    const answers = (await (callMe.deps.jev as unknown as () => Promise<JevAskResult>)()).answers!;
    answers[NUMBER_SOURCE_QUESTION_ID] = { choice: "yes" };
    const r = await classifyV2({ ...callMe.input, numberSourceQuestion: true }, callMe.deps);
    expect(r.kind === "decided" && r.action.steps.some((step) => step.kind === "reply")).toBe(false);
  });
});

describe("v2 decision preparation", () => {
  it("does no provider work when disabled or outside the canary", async () => {
    const { input, deps } = fixture();
    for (const off of [ALL_OFF, { ...flags, canaryPercent: 0 }]) {
      expect(await classifyV2({ ...input, flags: off }, deps)).toEqual({ kind: "off" });
    }
    expect(deps.jev).not.toHaveBeenCalled();
    expect(deps.haiku).not.toHaveBeenCalled();
    expect(deps.lookupValue).not.toHaveBeenCalled();
  });
  it("a confident acknowledgement books without Haiku", async () => {
    const { input, deps } = fixture({ just_ok: 0.95 });
    const result = await classifyV2(input, deps);
    expect(result).toMatchObject({ kind: "decided", action: { road: "book_appointment" } });
    expect(deps.haiku).not.toHaveBeenCalled();
  });
  it("a confident stop bypasses Haiku and keeps original provenance", async () => {
    const { input, deps } = fixture({ asked_stop: 0.7 });
    expect(await classifyV2(input, deps)).toMatchObject({ kind: "decided", decision: { provenance: { signal: "asked_stop", probability: 0.7 } }, action: { road: "stop" } });
    expect(deps.haiku).not.toHaveBeenCalled();
  });
  describe("A-8: after the repairs reply, Jev has no main road and Haiku is unsure", () => {
    const afterRepairs = [{ direction: "outbound" as const, body: v2ReplyText("price_too_high") }];
    it("case 11: needs_repairs 0.8 → the follow-up alert decides (no haiku_unsure hold)", async () => {
      const { input, deps } = fixture({ needs_repairs: 0.8 });
      const r = await classifyV2({ ...input, thread: afterRepairs }, deps);
      expect(deps.haiku).toHaveBeenCalledOnce();
      expect(r).toMatchObject({ kind: "decided", final: { road: "ALERT_haiku_unsure" }, priceOutcome: "follow_up_yes" });
      expect(JSON.stringify((r as { action: unknown }).action)).not.toContain("haiku_unsure");
    });
    it("case 12: no_repairs 0.8 → the realtor reply; every follow-up below 0.60 → the Price too high drip", async () => {
      const a = fixture({ no_repairs: 0.8 });
      expect(await classifyV2({ ...a.input, thread: afterRepairs }, a.deps)).toMatchObject({ priceOutcome: "no_repairs", action: { steps: [{ kind: "reply", key: "no_repairs_realtor" }] } });
      const b = fixture({ needs_repairs: 0.4, no_repairs: 0.4 });
      const rb = await classifyV2({ ...b.input, thread: afterRepairs }, b.deps);
      expect(rb).toMatchObject({ kind: "decided", priceOutcome: "other" });
      expect(JSON.stringify((rb as { action: unknown }).action)).toContain("drip");
    });
    it("case 13: a possible stop, a Haiku error or a main call-me still wins over a 0.9 follow-up", async () => {
      const stop = fixture({ needs_repairs: 0.9 });
      stop.deps.haiku = vi.fn(async () => ({ ok: true as const, option: "asked_stop", confidence: 0.9 }));
      expect(await classifyV2({ ...stop.input, thread: afterRepairs }, stop.deps)).toMatchObject({ priceOutcome: null, action: { road: "possible_stop" } });
      const err = fixture({ needs_repairs: 0.9 });
      err.deps.haiku = vi.fn(async () => { throw new Error("down"); });
      expect(await classifyV2({ ...err.input, thread: afterRepairs }, err.deps)).toMatchObject({ priceOutcome: null, action: { road: "haiku_error" } });
      const call = fixture({ asked_call: 0.95, needs_repairs: 0.9 });
      expect(await classifyV2({ ...call.input, thread: afterRepairs }, call.deps)).toMatchObject({ action: { road: "ALERT_call_me" } });
    });
  });
  it("Haiku transport failure holds even after a repairs reply", async () => {
    const { input, deps } = fixture({ named_price: 0.65, no_repairs: 0.99 });
    deps.haiku = vi.fn(async () => { throw new Error("private provider body"); });
    const result = await classifyV2({ ...input, thread: [{ direction: "outbound", body: v2ReplyText("price_too_high") }] }, deps);
    expect(result).toMatchObject({ kind: "decided", action: { road: "haiku_error" }, priceOutcome: null });
    expect(deps.lookupValue).not.toHaveBeenCalled();
    expect(JSON.stringify(result)).not.toContain("private provider body");
  });
  it("valid unsure retains Jev; a Haiku-decided stop holds", async () => {
    const { input, deps } = fixture({ just_ok: 0.65 });
    expect(await classifyV2(input, deps)).toMatchObject({ kind: "decided", final: { by: "jev_haiku_unsure" }, action: { road: "book_appointment" } });
    deps.haiku = vi.fn(async () => ({ ok: true as const, option: "asked_stop", confidence: 0.9 }));
    expect(await classifyV2(input, deps)).toMatchObject({ kind: "decided", decision: { road: "book_appointment" }, final: { by: "haiku", hold: true }, action: { road: "possible_stop" } });
  });
  it("ambiguous stop with Haiku disabled still holds and alerts", async () => {
    const { input, deps } = fixture({ asked_stop: 0.65 });
    expect(await classifyV2({ ...input, flags: { ...flags, haiku: false } }, deps)).toMatchObject({ kind: "decided", action: { road: "possible_stop" } });
    expect(deps.haiku).not.toHaveBeenCalled();
  });
  it("fails closed on incomplete or failed Jev without asking Haiku", async () => {
    const { input, deps } = fixture();
    deps.jev = vi.fn(async () => ({ answers: {}, latencyMs: 1 }));
    expect(await classifyV2(input, deps)).toEqual({ kind: "failed", reason: "jev_incomplete", jevUsage: null });
    deps.jev = vi.fn(async () => ({ answers: {}, latencyMs: 1, usage: { input_tokens: 700, output_tokens: 40 } }));
    expect(await classifyV2(input, deps)).toEqual({ kind: "failed", reason: "jev_incomplete", jevUsage: { input_tokens: 700, output_tokens: 40 } });
    deps.jev = vi.fn(async () => { throw new Error("private data"); });
    expect(await classifyV2(input, deps)).toEqual({ kind: "failed", reason: "jev_failed" });
    expect(deps.haiku).not.toHaveBeenCalled();
  });
  it("carries the Jev attempts it made into the result (spend ledger), decided or failed", async () => {
    const { input, deps } = fixture({ text_only: 0.95 });
    const answers = (await (deps.jev as unknown as () => Promise<JevAskResult>)()).answers!;
    deps.jev = vi.fn(async () => ({ answers, latencyMs: 1, attempts: ["timeout", "ok"] as const }));
    expect(await classifyV2(input, deps)).toMatchObject({ kind: "decided", jevAttempts: ["timeout", "ok"] });
    deps.jev = vi.fn(async () => { throw new JevAttemptsError(new Error("x"), ["server_error", "server_error", "server_error"]); });
    expect(await classifyV2(input, deps)).toEqual({ kind: "failed", reason: "jev_failed", jevAttempts: ["server_error", "server_error", "server_error"] });
  });
  it("asks follow-ups after an approved repairs reply with any exact footer", async () => {
    for (const footer of OPT_OUT_PHRASES) {
      const { input, deps } = fixture({ no_repairs: 0.9, not_interested: 0.9 });
      const body = `${v2ReplyText("price_too_high")} ${footer}`;
      expect(isAfterRepairsReply(body)).toBe(true);
      expect(await classifyV2({ ...input, thread: [{ direction: "outbound", body }] }, deps)).toMatchObject({ kind: "decided", priceOutcome: "no_repairs", action: { steps: [{ kind: "reply", key: "no_repairs_realtor" }] } });
      expect(deps.jev).toHaveBeenCalledWith(expect.objectContaining({ questions: expect.objectContaining({ no_repairs: expect.any(Object) }) }));
    }
    expect(isAfterRepairsReply(`${v2ReplyText("price_too_high")} Not approved text`)).toBe(false);
  });
  it("call-me beats repair follow-ups, and disabled price does not ask them", async () => {
    const { input, deps } = fixture({ asked_call: 0.95, no_repairs: 0.99 });
    const thread = [{ direction: "outbound" as const, body: v2ReplyText("price_too_high") }];
    expect(await classifyV2({ ...input, thread }, deps)).toMatchObject({ kind: "decided", action: { road: "ALERT_call_me" }, priceOutcome: null });
    await classifyV2({ ...input, thread, flags: { ...flags, price_check: false } }, deps);
    expect(vi.mocked(deps.jev).mock.calls.at(-1)![0].questions).not.toHaveProperty("no_repairs");
  });
  it("asked for our offer with no amount → book_appointment, asked_offer reply, Book appointment drip (road recorded as book)", async () => {
    const { input, deps } = fixture({ talked_price: 0.95, asked_offer: 0.95, named_price: 0.04 });
    const r = await classifyV2({ ...input, reply: "What's your offer?" }, deps);
    expect(r).toMatchObject({
      kind: "decided", priceOutcome: "asked_offer_no_amount",
      decision: { road: "price_check" },
      action: { road: "book_appointment", steps: [{ kind: "alert", reason: "hot_yes" }, { kind: "reply", key: "asked_offer" }, { kind: "drip", drip: "Book appointment" }] },
    });
    expect(JSON.stringify((r as { action: unknown }).action)).not.toContain("named_price");
    expect(deps.lookupValue).not.toHaveBeenCalled();
    const swapped = await classifyV2({ ...input, reply: "What's your offer?", askedHowNumber: true }, deps);
    expect(swapped).toMatchObject({ action: { road: "book_appointment", steps: [{ kind: "alert" }, { kind: "reply", key: "number_source" }, { kind: "drip" }] } });
  });
  it("after the repairs reply, an offer question runs the repairs follow-ups, not the asked-offer branch", async () => {
    const { input, deps } = fixture({ talked_price: 0.95, asked_offer: 0.95, named_price: 0.04 });
    const r = await classifyV2({ ...input, reply: "What's your offer?", thread: [{ direction: "outbound", body: v2ReplyText("price_too_high") }] }, deps);
    expect(r).toMatchObject({ kind: "decided", priceOutcome: "other" });
    expect(deps.lookupValue).not.toHaveBeenCalled();
  });
  it("uses the 80 percent check and replaces only the reply for number source", async () => {
    const { input, deps } = fixture({ named_price: 0.95 });
    expect(await classifyV2({ ...input, reply: "$180000" }, deps)).toMatchObject({ kind: "decided", priceOutcome: "too_high", action: { steps: [{ kind: "reply", key: "price_too_high" }] } });
    expect(await classifyV2({ ...input, reply: "$180000", askedHowNumber: true }, deps)).toMatchObject({ kind: "decided", action: { steps: [{ kind: "reply", key: "number_source" }] } });
  });
});

describe("F5: a bare ok right after the approved not-interested reply", () => {
  const afterNo = [{ direction: "outbound" as const, body: v2ReplyText("not_interested") }];
  const dripOnly = { road: "not_interested_drip", steps: [{ kind: "drip", drip: "Not interested", skipFirstStep: false }] };
  it("keeps the seller on the Not interested drip, no reply/alert/hold; decision stays row 19 book", async () => {
    const { input, deps } = fixture({ just_ok: 0.95 });
    const result = await classifyV2({ ...input, thread: afterNo }, deps);
    expect(result).toMatchObject({
      kind: "decided", priceOutcome: null,
      decision: { road: "book_appointment", provenance: { by: "jev", row: "19", signal: "just_ok" } },
    });
    expect(result.kind === "decided" && result.action).toEqual(dripOnly);
  });
  it("accepts the exact opt-out footers, never fuzzy text", async () => {
    for (const footer of OPT_OUT_PHRASES) {
      const body = `  ${v2ReplyText("not_interested")} ${footer}\n`;
      expect(isAfterNotInterestedReply(body)).toBe(true);
      const { input, deps } = fixture({ just_ok: 0.95 });
      expect(await classifyV2({ ...input, thread: [{ direction: "outbound", body }] }, deps)).toMatchObject({ action: dripOnly });
    }
    expect(isAfterNotInterestedReply(`${v2ReplyText("not_interested")} Not approved text`)).toBe(false);
    expect(isAfterNotInterestedReply(v2ReplyText("said_yes"))).toBe(false);
    expect(isAfterNotInterestedReply(null)).toBe(false);
  });
  it("only our LAST outbound counts", async () => {
    const { input, deps } = fixture({ just_ok: 0.95 });
    const thread = [...afterNo, { direction: "outbound" as const, body: v2ReplyText("nurture") }];
    expect(await classifyV2({ ...input, thread }, deps)).toMatchObject({ action: { road: "book_appointment" } });
  });
  it("just_ok after any other text keeps today's book action", async () => {
    const { input, deps } = fixture({ just_ok: 0.95 });
    const r = await classifyV2({ ...input, thread: [{ direction: "outbound", body: "Hi, is this the owner?" }] }, deps);
    expect(r).toMatchObject({ action: { road: "book_appointment", steps: expect.arrayContaining([{ kind: "reply", key: "said_yes" }]) } });
  });
  it("open_to_selling after the not-interested reply still books", async () => {
    const { input, deps } = fixture({ just_ok: 0.95, open_to_selling: 0.9 });
    expect(await classifyV2({ ...input, thread: afterNo }, deps)).toMatchObject({
      decision: { provenance: { signal: "open_to_selling" } }, action: { road: "book_appointment" },
    });
  });
  it("a stop is untouched", async () => {
    const { input, deps } = fixture({ just_ok: 0.95, asked_stop: 0.9 });
    expect(await classifyV2({ ...input, thread: afterNo }, deps)).toMatchObject({ action: { road: "stop" } });
  });
  it("also asked how we got the number: today's book action with the number-source reply", async () => {
    const { input, deps } = fixture({ just_ok: 0.95 });
    const r = await classifyV2({ ...input, thread: afterNo, askedHowNumber: true }, deps);
    if (r.kind !== "decided") throw new Error("expected decided");
    expect(r.action.road).toBe("book_appointment");
    expect(r.action.steps).toContainEqual({ kind: "reply", key: "number_source" });
  });
});

describe("yes -> Interested from the stored row of a real classification (end to end)", () => {
  const live: RoutingV2Flags = { ...flags, yes_interested: true };
  const afterRepairs = [{ direction: "outbound" as const, body: v2ReplyText("price_too_high") }];
  async function storedRow(overrides: Record<string, number>, over: Partial<Parameters<typeof classifyV2>[0]> = {}, value = 200000) {
    const { input, deps } = fixture(overrides);
    deps.lookupValue = vi.fn(async () => ({ kind: "value" as const, value, source: "cache" as const }));
    const result = await classifyV2({ ...input, ...over }, deps);
    if (result.kind === "off") throw new Error("classification off");
    return liveDecisionRow({ orgId: "o", propertyId, conversationId: null, inboundMessageId: "in1", expectedRevision: 1 }, result) as unknown as StoredLiveEvidence;
  }
  it("a repairs yes on its own promotes", async () => {
    const row = await storedRow({ needs_repairs: 0.9 }, { reply: "It needs a new roof", thread: afterRepairs });
    expect(row).toMatchObject({ road: "price_check", price_outcome: "follow_up_yes", jev_road: null });
    expect(shouldPromoteYesToInterested(live, propertyId, row)).toBe(true);
  });
  it("a not-interested reply that mentions repairs is stored as price_check + follow_up_yes but never promotes", async () => {
    const row = await storedRow({ not_interested: 0.9, needs_repairs: 0.9 }, { reply: "No thanks, not interested. It needs a new roof anyway.", thread: afterRepairs });
    expect(row).toMatchObject({ road: "price_check", price_outcome: "follow_up_yes" });
    expect(row.jev_road).not.toBeNull();
    expect(shouldPromoteYesToInterested(live, propertyId, row)).toBe(false);
  });
  it("a refusal that repeats the price (price signals outrank not_interested) keeps a price_check main road but never promotes", async () => {
    const signals = { named_price: 0.95, talked_price: 0.95, needs_repairs: 0.95 };
    const reply = "No thanks, not interested. I said 178k; it needs a roof anyway.";
    const declined = await storedRow({ ...signals, not_interested: 0.95 }, { reply, thread: afterRepairs });
    expect(declined).toMatchObject({ road: "price_check", price_outcome: "follow_up_yes", jev_road: "price_check" });
    expect(shouldPromoteYesToInterested(live, propertyId, declined)).toBe(false);
    const open = await storedRow(signals, { reply: "I said 178k but it needs a roof", thread: afterRepairs });
    expect(open).toMatchObject({ road: "price_check", price_outcome: "follow_up_yes", jev_road: "price_check" });
    expect(shouldPromoteYesToInterested(live, propertyId, open)).toBe(true);
  });
  it("a too-high ask does not promote; a fair ask does", async () => {
    const named = { talked_price: 0.95, named_price: 0.95 };
    const high = await storedRow(named, { reply: "178k" }, 200000);
    expect(high).toMatchObject({ road: "price_check", price_outcome: "too_high" });
    expect(shouldPromoteYesToInterested(live, propertyId, high)).toBe(false);
    const fair = await storedRow(named, { reply: "100k" }, 200000);
    expect(fair).toMatchObject({ road: "price_check", price_outcome: "fair" });
    expect(shouldPromoteYesToInterested(live, propertyId, fair)).toBe(true);
  });
});
