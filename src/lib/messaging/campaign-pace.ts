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
 * none is in flight. An attempt that errored after the provider may have been
 * contacted counts as handed off. Returns when to try again, or null when clear.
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

  // In-flight first: a row that leaves pending between the reads is still
  // seen by one of the later ones.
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

  const now = Date.now();
  // Errored attempts have no sent_at. This includes `messageId` itself: the
  // stamp on a claimed row comes from an earlier attempt.
  const { data: lastContact, error: lastContactError } = await supabase
    .from("messages")
    .select("contacted_at:metadata->>providerContactedAt")
    .eq("campaign_id", args.campaignId)
    .gte("metadata->>providerContactedAt", new Date(now - paceMs).toISOString())
    .order("metadata->>providerContactedAt", { ascending: false })
    .limit(1);
  if (lastContactError) return { retryAt: null, error: lastContactError.message };

  const lastMs = Math.max(
    Date.parse(lastSent?.[0]?.sent_at ?? "") || 0,
    Date.parse(lastContact?.[0]?.contacted_at ?? "") || 0,
  );
  if (lastMs + paceMs <= now) return { retryAt: null, error: null };
  // sent_at is the database clock; never wait longer than one interval.
  return {
    retryAt: new Date(Math.min(lastMs, now) + paceMs).toISOString(),
    error: null,
  };
}
