import type { SupabaseClient } from "@supabase/supabase-js";

import { reportError } from "@/lib/errors/report";
import { LEAD_EVENT_TYPES, recordLeadEvent } from "@/lib/events";
import type { Database } from "@/lib/supabase/types";

import { v2SliceAllowed, type RoutingV2Flags } from "./flags";
import type { StoredLiveEvidence } from "./live-dispatch";
import { DEFAULT_CUTOFF } from "./order";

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
