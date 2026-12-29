import type { SupabaseClient } from "@supabase/supabase-js";

import { reportError } from "@/lib/errors/report";
import { campaignPaceMs } from "@/lib/messaging/campaign-pace";
import { checkCampaignSendWindow } from "@/lib/messaging/campaign-send-window";
import { STATE_TO_TZ } from "@/lib/messaging/quiet-hours";
import {
  failQueuedMessage,
  releaseQueuedMessage,
  type SendSmsOutcome,
} from "@/lib/messaging/send";
import type { Database } from "@/lib/supabase/types";

/** The My Leads queue calls a text "overdue" 30 minutes past scheduled_for. */
const LEAD_OVERDUE_REFRESH_MS = 25 * 60_000;
/** Ids travel in the request URL, so keep the batch small. */
const LEAD_REFRESH_LIMIT = 100;

type Supabase = SupabaseClient<Database>;
type CampaignHead = { campaignId: string; messageId: string; paceMs: number };

/** Recipient states where campaign texts may not go out at `now`. */
function closedStates(now: Date): string[] {
  return Object.keys(STATE_TO_TZ)
    .filter((state) => !checkCampaignSendWindow(state, now).ok)
    .flatMap((state) => [state, state.toLowerCase()]);
}

/**
 * The oldest due text of every campaign that has one in an open time zone.
 * Texts in closed zones are skipped, not moved, so one zone never holds up
 * another. States we cannot place still come through; the release check
 * blocks those.
 */
async function fetchCampaignHeads(supabase: Supabase): Promise<CampaignHead[]> {
  const now = new Date();
  let query = supabase
    .from("campaigns")
    .select("id, pace_seconds, messages!inner(id, properties!inner(state))")
    .eq("messages.channel", "sms")
    .eq("messages.direction", "outbound")
    .eq("messages.status", "queued")
    .lte("messages.scheduled_for", now.toISOString());
  const closed = closedStates(now);
  if (closed.length > 0) {
    query = query.not("messages.properties.state", "in", `(${closed.join(",")})`);
  }
  const { data, error } = await query
    .order("scheduled_for", { referencedTable: "messages", ascending: true })
    .order("id", { referencedTable: "messages", ascending: true })
    .limit(1, { referencedTable: "messages" });
  if (error) throw new Error(`fetch due campaign messages failed: ${error.message}`);
  return (data ?? []).flatMap((row) =>
    row.messages[0]
      ? [
          {
            campaignId: row.id,
            messageId: row.messages[0].id,
            paceMs: campaignPaceMs(row.pace_seconds),
          },
        ]
      : [],
  );
}

/**
 * Campaign texts waiting for their turn stay queued with a past
 * scheduled_for. The My Leads queue would flag those on a lead as stuck, so
 * re-stamp them. Prospects never appear there and are left alone.
 */
async function refreshWaitingLeadTexts(supabase: Supabase): Promise<void> {
  const { data, error } = await supabase
    .from("messages")
    .select("id, properties!inner(status)")
    .eq("status", "queued")
    .not("campaign_id", "is", null)
    .lt("scheduled_for", new Date(Date.now() - LEAD_OVERDUE_REFRESH_MS).toISOString())
    .neq("properties.status", "prospect")
    .order("scheduled_for", { ascending: true })
    .limit(LEAD_REFRESH_LIMIT);
  if (error) throw new Error(`fetch waiting lead texts failed: ${error.message}`);
  if (!data || data.length === 0) return;
  const { error: updateError } = await supabase
    .from("messages")
    .update({ scheduled_for: new Date().toISOString() })
    .in("id", data.map((row) => row.id))
    .eq("status", "queued");
  if (updateError) throw new Error(`refresh waiting lead texts failed: ${updateError.message}`);
}

/**
 * Release campaign texts one per campaign per pace interval, waiting in-tick
 * for the next slot. A backlog (overnight, an outage, a provider pause) is
 * worked off at the campaign's pace, never faster. `releaseQueuedMessage`
 * enforces the same pace across ticks and overlapping workers.
 */
export async function drainCampaignMessages(
  supabase: Supabase,
  opts: {
    remainingMs: () => number;
    limit: number;
    deferMs: number;
    sleep: (ms: number) => Promise<void>;
  },
): Promise<{ attempts: number; outcomes: Record<string, number> }> {
  const outcomes: Record<string, number> = {};
  const nextSlotMs = new Map<string, number>();
  let attempts = 0;

  try {
    await refreshWaitingLeadTexts(supabase);
  } catch (error) {
    reportError(error, { tags: { surface: "cron_sequence_tick_campaign_refresh" } });
  }

  const defer = (messageId: string) =>
    supabase
      .from("messages")
      .update({ scheduled_for: new Date(Date.now() + opts.deferMs).toISOString() })
      .eq("id", messageId)
      .eq("status", "queued");

  while (attempts < opts.limit && opts.remainingMs() > 0) {
    const heads = await fetchCampaignHeads(supabase);
    if (heads.length === 0) break;
    const slotOf = (head: CampaignHead) => nextSlotMs.get(head.campaignId) ?? 0;
    const ready = heads.filter((head) => slotOf(head) <= Date.now());
    if (ready.length === 0) {
      const waitMs = Math.min(...heads.map(slotOf)) - Date.now();
      if (waitMs >= opts.remainingMs()) break;
      await opts.sleep(waitMs);
      continue;
    }

    for (const head of ready) {
      if (attempts >= opts.limit || opts.remainingMs() <= 0) break;
      attempts += 1;
      let outcome: SendSmsOutcome;
      try {
        outcome = await releaseQueuedMessage(supabase, head.messageId);
      } catch (error) {
        outcome = {
          status: "db_error",
          error: error instanceof Error ? error.message : "campaign release failed",
        };
      }
      outcomes[outcome.status] = (outcomes[outcome.status] ?? 0) + 1;

      switch (outcome.status) {
        case "blocked_provider_off":
          return { attempts, outcomes };
        case "blocked_not_due":
          nextSlotMs.set(head.campaignId, Date.parse(outcome.retryAt));
          break;
        // Nothing was sent, so the campaign's next text may take this slot.
        case "blocked_quiet_hours":
          await defer(head.messageId);
          break;
        case "blocked_no_consent":
        case "blocked_terminal_dispo":
          await failQueuedMessage(
            supabase,
            head.messageId,
            `${outcome.reason} (failed by sequence-tick drain).`,
          );
          break;
        case "blocked_landline":
        case "blocked_automated_suppressed":
        case "blocked_campaign_paused":
          break;
        default:
          // Sent, or the provider may have been reached: use up the slot. An
          // errored row that is still queued steps aside for the next one.
          nextSlotMs.set(head.campaignId, Date.now() + head.paceMs);
          if (outcome.status === "db_error") {
            reportError(new Error(outcome.error), {
              tags: { surface: "cron_sequence_tick_drain_release" },
              extra: { messageId: head.messageId, outcomeStatus: outcome.status },
            });
            await defer(head.messageId);
          }
      }
    }
  }
  return { attempts, outcomes };
}
