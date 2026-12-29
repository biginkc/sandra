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
/** Shortest wait after "not yet", in case the given retry time has passed. */
const MIN_RETRY_MS = 1_000;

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
 * blocks those. Paused campaigns are left out and their rows left alone:
 * resume_campaign_queue gives every row a new time, spaced at the pace.
 */
async function fetchCampaignHeads(supabase: Supabase): Promise<CampaignHead[]> {
  const now = new Date();
  let query = supabase
    .from("campaigns")
    .select("id, pace_seconds, messages!inner(id, properties!inner(state))")
    .neq("status", "paused")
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
 *
 * Two rules keep one bad row or campaign from holding up the rest:
 * - every attempt uses up its campaign's slot, sent or not, so each pass over
 *   the campaigns ends in a wait and the loop cannot spin;
 * - a text that did not go out never stays first in line (see `stepAside`).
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

  /** Move a row that is still queued and still due behind the campaign's other rows. */
  const stepAside = async (messageId: string) => {
    const now = Date.now();
    const { error } = await supabase
      .from("messages")
      .update({ scheduled_for: new Date(now + opts.deferMs).toISOString() })
      .eq("id", messageId)
      .eq("status", "queued")
      .lte("scheduled_for", new Date(now).toISOString());
    if (error) {
      reportError(new Error(`defer campaign message failed: ${error.message}`), {
        tags: { surface: "cron_sequence_tick_campaign_defer" },
        extra: { messageId },
      });
    }
  };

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

      nextSlotMs.set(head.campaignId, Date.now() + head.paceMs);

      switch (outcome.status) {
        case "blocked_provider_off":
          return { attempts, outcomes };
        case "sent":
          break;
        case "blocked_not_due":
          // Another send holds the slot; keep this row first in line.
          nextSlotMs.set(
            head.campaignId,
            Math.max(Date.parse(outcome.retryAt) || 0, Date.now() + MIN_RETRY_MS),
          );
          break;
        case "blocked_campaign_paused":
          // Paused after we picked the row: done with this campaign this tick.
          nextSlotMs.set(head.campaignId, Infinity);
          break;
        // Can never send. The release usually failed the row already; this
        // covers the cases where it did not.
        case "blocked_no_consent":
        case "blocked_terminal_dispo":
        case "blocked_landline":
        case "blocked_automated_suppressed":
          await failQueuedMessage(
            supabase,
            head.messageId,
            `${outcome.reason} (failed by sequence-tick drain).`,
          );
          await stepAside(head.messageId);
          break;
        case "db_error":
          reportError(new Error(outcome.error), {
            tags: { surface: "cron_sequence_tick_drain_release" },
            extra: { messageId: head.messageId, outcomeStatus: outcome.status },
          });
          await stepAside(head.messageId);
          break;
        // The release has normally failed the row or set its retry time, and
        // stepAside leaves such rows alone. Anything else waits deferMs.
        case "blocked_quiet_hours":
        case "blocked_fresh_state_unavailable":
        case "blocked_before_provider":
        case "blocked_no_approved_sender":
        case "blocked_no_phone":
        case "blocked_sequence_authorization":
        case "provider_deferred":
        case "provider_failed":
        case "provider_unknown":
        case "contact_not_found":
        case "property_not_found":
        case "queued":
        case "paused":
        case "skipped_duplicate_destination":
          await stepAside(head.messageId);
          break;
        default: {
          // A new outcome must be placed above; this line stops the build.
          const unhandled: never = outcome;
          throw new Error(`unhandled campaign release outcome: ${JSON.stringify(unhandled)}`);
        }
      }
    }
  }
  return { attempts, outcomes };
}
