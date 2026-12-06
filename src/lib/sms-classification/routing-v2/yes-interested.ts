import type { SupabaseClient } from "@supabase/supabase-js";

import { APPROVED_REPLY_TEXTS } from "@/lib/ai-responder/approved-reply-texts";
import { reportError } from "@/lib/errors/report";
import { LEAD_EVENT_TYPES, recordLeadEvent } from "@/lib/events";
import type { Database } from "@/lib/supabase/types";

import { v2SliceAllowed, type RoutingV2Flags } from "./flags";
import type { StoredLiveEvidence } from "./live-dispatch";
import { DEFAULT_CUTOFF } from "./order";
import { parseReaction } from "./route";

/**
 * A "yes" text moves the seller to Interested so Norma calls them (owner decision 2026-12-03).
 * Exactly these routing v2 roads count as a yes. Nothing else is promoted.
 */
export const YES_INTERESTED_ROADS: ReadonlySet<string> = new Set([
  "book_appointment",
  "reaction+book_appointment",
  "driving_reply+book_appointment",
  "ALERT_call_me",
  "price_check",
  "ALERT_reason_to_sell",
]);

export function isYesInterestedRoad(road: string | null | undefined): boolean {
  return typeof road === "string" && YES_INTERESTED_ROADS.has(road);
}

/**
 * A named price is a yes only when the stored price result is one of these (owner decisions
 * 2026-12-03): `fair` ("only a fair price moves a seller to Interested"), or `follow_up_yes`
 * (after our repairs reply to a too-high ask, the seller gave one of the REPAIRS_ALERT_IDS
 * answers). Too high, no single amount ("1 billion"), no value, flag off, any other repairs
 * follow-up or a missing result never promote. Fail closed.
 */
export const YES_INTERESTED_PRICE_OUTCOMES: ReadonlySet<string> = new Set(["fair", "follow_up_yes"]);

/**
 * The seller's own road for this inbound, before a repairs follow-up replaced the action road
 * with `price_check`. Mirrors classify.ts `effective.road` exactly: the second opinion's final
 * road when it ran and was not unsure, else Jev's road ("Jev had no main road and the second
 * opinion is unsure" leaves Jev's `null`, and the follow-up answer decides). `null` = the reply
 * had no main road. `undefined` = not known (a held / failed second opinion, which never reaches
 * a follow-up, or a stored row lacking the column): fail closed.
 */
export function storedMainRoad(e: Pick<StoredLiveEvidence, "jev_road" | "haiku">): string | null | undefined {
  const h = e.haiku;
  if (h) {
    if (h.hold === true || h.final_by === "haiku_failed" || h.final_road === undefined) return undefined;
    if (h.final_road !== "ALERT_haiku_unsure") return h.final_road;
  }
  return e.jev_road;
}

/**
 * Did the seller decline in this same reply? Price and reason-to-sell signals outrank
 * `not_interested` in the order table, so "not interested, I said 178k, it needs a roof anyway"
 * keeps a price_check main road. Read the recorded not_interested probability directly:
 * `false` only when it is a valid number under the cutoff; missing / invalid = `undefined`
 * (unknown, fail closed).
 */
export function storedSaidNotInterested(e: Pick<StoredLiveEvidence, "probabilities">): boolean | undefined {
  const p = e.probabilities?.not_interested;
  if (typeof p !== "number" || !Number.isFinite(p) || p < 0 || p > 1) return undefined;
  return p >= DEFAULT_CUTOFF;
}

/**
 * `mainRoad` and `saidNotInterested` matter only for `follow_up_yes`: the repairs follow-up
 * overrides almost every main road (a "not interested, it needs a roof anyway" reply is stored
 * as price_check + follow_up_yes), so that result promotes only when the seller's own road was
 * none (`null`) or itself a yes road, AND the same reply was not a not-interested at the cutoff.
 * A no-type road, an unknown road, a decline or an unknown decline never promotes.
 */
export function isYesInterestedDecision(
  road: string | null | undefined,
  priceOutcome: string | null | undefined,
  mainRoad: string | null | undefined,
  saidNotInterested: boolean | undefined,
): boolean {
  if (!isYesInterestedRoad(road)) return false;
  if (road !== "price_check") return true;
  if (typeof priceOutcome !== "string" || !YES_INTERESTED_PRICE_OUTCOMES.has(priceOutcome)) return false;
  if (priceOutcome === "follow_up_yes") {
    return saidNotInterested === false && (mainRoad === null || isYesInterestedRoad(mainRoad));
  }
  return true;
}

/**
 * Acts only when questions_live AND yes_interested are on AND the property is v2-eligible AND
 * the stored decision is a yes (a price_check road also needs a promoting stored price result).
 */
export function shouldPromoteYesToInterested(
  flags: RoutingV2Flags,
  propertyId: string,
  evidence: Pick<StoredLiveEvidence, "road" | "price_outcome" | "jev_road" | "haiku" | "probabilities">,
): boolean {
  return v2SliceAllowed(flags, "yes_interested", propertyId)
    && isYesInterestedDecision(evidence.road, evidence.price_outcome, storedMainRoad(evidence), storedSaidNotInterested(evidence));
}

/** Only these statuses move forward to Interested; a lead is never moved backwards. */
const PROMOTABLE_STATUSES = new Set(["prospect", "new_lead"]);

export const YES_INTERESTED_SOURCE_TYPE = "routing_v2_yes_interested";

export type PromoteYesResult =
  | { kind: "moved"; from: string }
  | { kind: "skipped"; reason: "not_found" | "not_promotable" | "dnc_locked" | "lost_race" }
  | { kind: "error" };

/**
 * Compare-and-set the property's status to 'interested' from exactly the status just read
 * (only 'prospect' / 'new_lead', never a DNC-locked row), then record one STATUS_CHANGED
 * lead event keyed to the inbound message. Never throws: failures are reported and swallowed
 * so the reply/drip path is never failed by this effect.
 */
export async function promoteYesToInterested(
  supabase: SupabaseClient<Database>,
  args: { propertyId: string; inboundMessageId: string },
): Promise<PromoteYesResult> {
  const { propertyId, inboundMessageId } = args;
  try {
    const { data: current, error: readError } = await supabase
      .from("properties")
      .select("status, is_dnc_locked")
      .eq("id", propertyId)
      .maybeSingle();
    if (readError) throw readError;
    if (!current) return { kind: "skipped", reason: "not_found" };
    const from = current.status as string;
    if (!PROMOTABLE_STATUSES.has(from)) return { kind: "skipped", reason: "not_promotable" };
    if (current.is_dnc_locked !== false) return { kind: "skipped", reason: "dnc_locked" };

    const { data: moved, error: updateError } = await supabase
      .from("properties")
      .update({ status: "interested", updated_at: new Date().toISOString() })
      .eq("id", propertyId)
      .eq("status", from)
      .eq("is_dnc_locked", false)
      .select("id")
      .maybeSingle();
    if (updateError) throw updateError;
    if (!moved) return { kind: "skipped", reason: "lost_race" };

    await recordLeadEvent({
      propertyId,
      eventType: LEAD_EVENT_TYPES.STATUS_CHANGED,
      actorType: "system",
      payload: { from, to: "interested" },
      sourceType: YES_INTERESTED_SOURCE_TYPE,
      sourceId: inboundMessageId,
    });
    return { kind: "moved", from };
  } catch (e) {
    reportError(e, {
      tags: { surface: "routing_v2_yes_interested" },
      extra: { propertyId, inboundMessageId },
    });
    return { kind: "error" };
  }
}

/**
 * Owner decision 2026-12-06: "a Like or a yes that answers our check-back text is not a yes; a
 * Dislike is not a yes; a later no moves an Interested seller back to Prospect". The check-back
 * texts are exactly these approved replies, used by reference (never copied).
 */
export const CHECK_BACK_TEXTS: readonly string[] = [APPROVED_REPLY_TEXTS.not_interested, APPROVED_REPLY_TEXTS.nurture];

/** Straight quotes for curly ones, single spaces, trimmed. */
function normaliseText(s: string): string {
  return s.replace(/[“”„‟″]/g, '"').replace(/[‘’‚‛′]/g, "'").replace(/\s+/g, " ").trim();
}

/** Whitespace/quote-normalised equality with one of the check-back texts. */
export function isCheckBackText(body: string | null | undefined): boolean {
  if (typeof body !== "string") return false;
  const n = normaliseText(body);
  return CHECK_BACK_TEXTS.some((t) => normaliseText(t) === n);
}

/**
 * A reaction whose quoted text is a check-back text. Carriers truncate the quote ("…" or "...")
 * and use straight or curly quotes, so the quote (closing quote and ellipsis stripped) must be at
 * least 20 characters and a prefix of (or equal to) a check-back text.
 */
export function isCheckBackReaction(body: string): boolean {
  const r = parseReaction(body);
  if (!r) return false;
  let q = normaliseText(r.quoted);
  for (let prev = ""; prev !== q;) {
    prev = q;
    q = q.replace(/["']+$/, "").replace(/(…|\.\.\.)$/, "").trim();
  }
  if (q.length < 20) return false;
  return CHECK_BACK_TEXTS.some((t) => normaliseText(t).startsWith(q));
}

export type NotAYesReason = "disliked_reaction" | "check_back_answer";

/** From the seller text alone: a Dislike, or a reaction to a check-back text, is never a yes. */
export function inboundNotAYesReason(body: string): NotAYesReason | null {
  const r = parseReaction(body);
  if (r && r.kind.toLowerCase() === "disliked") return "disliked_reaction";
  if (isCheckBackReaction(body)) return "check_back_answer";
  return null;
}

/**
 * Was the property's newest outbound SMS sent before this inbound exactly a check-back text?
 * `"error"` on any read failure (callers fail closed). Never throws.
 */
export async function previousOutboundIsCheckBack(
  supabase: SupabaseClient<Database>,
  args: { propertyId: string; inboundMessageId: string },
): Promise<boolean | "error"> {
  try {
    const { data: inbound, error: inboundError } = await supabase
      .from("messages")
      .select("created_at")
      .eq("id", args.inboundMessageId)
      .maybeSingle();
    if (inboundError) throw inboundError;
    if (!inbound?.created_at) throw new Error("inbound message not found");
    const { data: prev, error: prevError } = await supabase
      .from("messages")
      .select("body")
      .eq("property_id", args.propertyId)
      .eq("channel", "sms")
      .eq("direction", "outbound")
      // Only a text that actually went out (a failed send has no sent_at).
      // Ordered by send time: queued texts are created before delivery, so creation order is
      // not send order. The inbound row's only arrival time is created_at (no received column).
      .not("sent_at", "is", null)
      .lt("sent_at", inbound.created_at)
      .order("sent_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (prevError) throw prevError;
    return isCheckBackText(prev?.body);
  } catch (e) {
    reportError(e, { tags: { surface: "routing_v2_yes_interested" }, extra: { ...args, step: "previous_outbound" } });
    return "error";
  }
}

/**
 * Is there a newer SMS inbound on the property than this one? "error" when it cannot be told
 * (callers treat it as "yes": fail closed). Shared by the v2 dispatch and the keyword exits.
 */
export async function newerInboundExists(
  supabase: SupabaseClient<Database>,
  propertyId: string,
  inboundMessageId: string,
): Promise<"yes" | "no" | "error"> {
  try {
    const { data: me, error } = await supabase.from("messages").select("created_at").eq("id", inboundMessageId).maybeSingle();
    if (error || !me) return "error";
    const { data: newer, error: newerError } = await supabase.from("messages").select("id, created_at")
      .eq("property_id", propertyId).eq("direction", "inbound").eq("channel", "sms").gte("created_at", me.created_at)
      .neq("id", inboundMessageId).limit(20);
    if (newerError) return "error";
    return (newer ?? []).some((m) => m.created_at > me.created_at || m.id > inboundMessageId) ? "yes" : "no";
  } catch {
    return "error";
  }
}

/** Exactly these roads are a later "no" that moves an Interested seller back to Prospect. */
export const NO_FROM_INTERESTED_ROADS: ReadonlySet<string> = new Set(["not_interested_drip", "stop", "wrong_number_close"]);

export function isNoFromInterestedRoad(road: string | null | undefined): boolean {
  return typeof road === "string" && NO_FROM_INTERESTED_ROADS.has(road);
}

/**
 * Which committed outcomes of a no road demote: the applied not_interested transition and the
 * wrong-number close (applied / replayed / this-property close) = auto_closed; a stop that was
 * suppressed (opted_out) or held for a person (escalated). Never: superseded, phone_suppressed
 * or any other skip, a retry (not settled), or a hold on a non-stop road (context changed,
 * no sequence, failures).
 */
export function noFromInterestedOutcomeDemotes(road: string | null | undefined, outcome: { outcome: string }): boolean {
  if (!isNoFromInterestedRoad(road)) return false;
  if (outcome.outcome === "auto_closed") return road !== "stop";
  if (road === "stop") return outcome.outcome === "opted_out" || outcome.outcome === "escalated";
  return false;
}

export const NO_FROM_INTERESTED_SOURCE_TYPE = "routing_v2_no_from_interested";

export type DemoteNoResult =
  | { kind: "moved"; from: "interested" }
  | { kind: "skipped"; reason: "not_found" | "not_interested_status" | "dnc_locked" | "lost_race" }
  | { kind: "error" };

/**
 * Compare-and-set 'interested' -> 'prospect' (any other status is left alone), then record one
 * STATUS_CHANGED lead event keyed to the inbound message. Never throws.
 */
export async function demoteInterestedOnNo(
  supabase: SupabaseClient<Database>,
  args: { propertyId: string; inboundMessageId: string; reason: string },
): Promise<DemoteNoResult> {
  const { propertyId, inboundMessageId, reason } = args;
  try {
    const { data: current, error: readError } = await supabase
      .from("properties")
      .select("status, is_dnc_locked")
      .eq("id", propertyId)
      .maybeSingle();
    if (readError) throw readError;
    if (!current) return { kind: "skipped", reason: "not_found" };
    if (current.status !== "interested") return { kind: "skipped", reason: "not_interested_status" };
    // A DNC-locked row is read-only (properties_true_dnc_lock_guard); the update would raise.
    if (current.is_dnc_locked !== false) return { kind: "skipped", reason: "dnc_locked" };

    const { data: moved, error: updateError } = await supabase
      .from("properties")
      .update({ status: "prospect", updated_at: new Date().toISOString() })
      .eq("id", propertyId)
      .eq("status", "interested")
      .eq("is_dnc_locked", false)
      .select("id")
      .maybeSingle();
    if (updateError) throw updateError;
    if (!moved) return { kind: "skipped", reason: "lost_race" };

    await recordLeadEvent({
      propertyId,
      eventType: LEAD_EVENT_TYPES.STATUS_CHANGED,
      actorType: "system",
      payload: { from: "interested", to: "prospect", reason },
      sourceType: NO_FROM_INTERESTED_SOURCE_TYPE,
      sourceId: inboundMessageId,
    });
    return { kind: "moved", from: "interested" };
  } catch (e) {
    reportError(e, {
      tags: { surface: "routing_v2_no_from_interested" },
      extra: { propertyId, inboundMessageId, reason },
    });
    return { kind: "error" };
  }
}
