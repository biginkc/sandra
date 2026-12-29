import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/supabase/types";

import { defaultSmsPaceSeconds } from "./pacing";

/** Milliseconds between two texts of one campaign. */
export function campaignPaceMs(paceSeconds: number | null | undefined): number {
  const seconds =
    paceSeconds && paceSeconds > 0
      ? paceSeconds
      : defaultSmsPaceSeconds("saved_campaign");
  return seconds * 1000;
}

/**
 * Release-time pace guard: a campaign text may go out only when the
 * campaign's previous one was handed off at least one pace interval ago and
 * none is in flight. Returns when to try again, or null when clear.
 *
 * `messageId` is excluded so the check can run again after the row is
 * claimed: two overlapping workers that claimed different rows of one
 * campaign then see each other, and at least one backs off.
 */
export async function campaignPaceRetryAt(
  supabase: SupabaseClient<Database>,
  args: { campaignId: string; messageId: string; pendingStaleMs: number },
): Promise<{ retryAt: string | null; error: string | null }> {
  const { data: campaign, error: campaignError } = await supabase
    .from("campaigns")
    .select("pace_seconds")
    .eq("id", args.campaignId)
    .maybeSingle();
  if (campaignError) return { retryAt: null, error: campaignError.message };
  const paceMs = campaignPaceMs(campaign?.pace_seconds);

  // In-flight first, then sent: a row moving pending → sent between the two
  // reads is still seen by the second one.
  const { data: inFlight, error: inFlightError } = await supabase
    .from("messages")
    .select("id")
    .eq("campaign_id", args.campaignId)
    .eq("status", "pending")
    .neq("id", args.messageId)
    .gte(
      "metadata->providerAttempt->>pendingAt",
      new Date(Date.now() - args.pendingStaleMs).toISOString(),
    )
    .limit(1);
  if (inFlightError) return { retryAt: null, error: inFlightError.message };
  if ((inFlight ?? []).length > 0) {
    return { retryAt: new Date(Date.now() + paceMs).toISOString(), error: null };
  }

  const { data: lastSent, error: lastSentError } = await supabase
    .from("messages")
    .select("sent_at")
    .eq("campaign_id", args.campaignId)
    .eq("direction", "outbound")
    .neq("id", args.messageId)
    .not("sent_at", "is", null)
    .order("sent_at", { ascending: false })
    .limit(1);
  if (lastSentError) return { retryAt: null, error: lastSentError.message };
  const lastSentMs = Date.parse(lastSent?.[0]?.sent_at ?? "");
  const now = Date.now();
  if (!Number.isFinite(lastSentMs) || lastSentMs + paceMs <= now) {
    return { retryAt: null, error: null };
  }
  // sent_at is the database clock; never wait longer than one interval.
  return {
    retryAt: new Date(Math.min(lastSentMs, now) + paceMs).toISOString(),
    error: null,
  };
}
