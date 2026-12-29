import { NextResponse } from "next/server";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";

import { reportError } from "@/lib/errors/report";
import { NORMA_OPEN_STATUSES } from "@/lib/norma";
import { processEnrollmentTick } from "@/lib/sequences/tick";
import {
  failQueuedMessage,
  PROVIDER_PENDING_STALE_MS,
  releaseQueuedMessage,
} from "@/lib/messaging/send";
import type { Database, Json } from "@/lib/supabase/types";

import { drainCampaignMessages } from "./campaign-drain";

/**
 * Vercel cron → `/api/cron/sequence-tick` every 5 minutes.
 *
 * Fetches up to `BATCH_SIZE` active enrollments due for processing, then
 * hands each one off to `processEnrollmentTick` which handles claim +
 * pause-rule checks + action + advance. The service-role client bypasses
 * RLS; combined with the `sequence_step_runs` unique-index claim, this
 * endpoint is safe to call concurrently (e.g. if Vercel double-fires a
 * scheduled invocation).
 *
 * Returns a summary of outcomes so the cron dashboard can reason about
 * health at a glance.
 *
 * Time budget: before the 2026-06-12 incident this route had no
 * maxDuration and an unbounded drain loop — with a bulk campaign's
 * 8k+ queued messages coming due, Vercel killed the function mid-batch
 * on EVERY run (504 every 5 minutes), churning the DB and risking
 * messages stranded in 'pending'. Both loops now stop cleanly when the
 * elapsed-time budget is spent and report `budgetExhausted` so the cron
 * dashboard can see partial runs. maxDuration gives the worst case
 * (slow provider + slow DB) room to exit through our own guard instead
 * of the platform kill.
 */

const BATCH_SIZE = 100;
/**
 * A full page of retained claims must not hide the first independently due
 * enrollment behind it. Look ahead by at most one normal page; the regular
 * work page remains capped at BATCH_SIZE and the elapsed-time guard still
 * wins over this bounded fairness scan. Retained rows beyond this cap remain
 * fenced and wait for stale-claim reconciliation or a later tick.
 */
const RETAINED_CLAIM_LOOKAHEAD_ROWS = BATCH_SIZE;
/** Max queued-message releases per tick. The elapsed-time budget below is
 *  still the hard safety rail; this cap lets healthy runs catch up faster
 *  while stopping cleanly before the platform can kill the invocation. */
export const DRAIN_BATCH_SIZE = 240;
/** Stop starting new work after this much elapsed time — leaves the
 *  remaining maxDuration as headroom for the in-flight release to
 *  finish and the summary to flush. */
const TICK_BUDGET_MS = 240_000;
/** How far a quiet-hours-blocked row is pushed out of the due-window.
 *  Without this, oldest-first + a hard cap lets a head of blocked rows
 *  pin the queue: every tick re-selects the same blocked rows and
 *  eligible messages behind them never release. (Opted-out rows are
 *  terminal-failed instead — they can never become sendable.) */
const BLOCKED_DEFER_MS = 30 * 60_000;

function createServiceRoleClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY ??
    process.env.TEST_SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error(
      "sequence-tick cron needs NEXT_PUBLIC_SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY.",
    );
  }
  return createSupabaseClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

async function handle(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return NextResponse.json(
      { error: "CRON_SECRET not configured" },
      { status: 500 },
    );
  }
  const auth = request.headers.get("authorization");
  if (auth !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const supabase = createServiceRoleClient();
    const summary = await runSequenceTick(supabase);
    return NextResponse.json({ ok: true, ...summary });
  } catch (e) {
    reportError(e, { tags: { surface: "cron_sequence_tick" } });
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "unknown" },
      { status: 500 },
    );
  }
}

/**
 * Exported separately from the route so integration tests can drive it
 * against the test Supabase without constructing an HTTP request +
 * setting CRON_SECRET. Production always goes through the handler.
 */
export async function runSequenceTick(
  supabase: ReturnType<typeof createServiceRoleClient>,
  opts: {
    budgetMs?: number;
    drainLimit?: number;
    /** Test seam: how the campaign drain waits for its next slot. */
    sleep?: (ms: number) => Promise<void>;
  } = {},
): Promise<{
  processed: number;
  outcomes: Record<string, number>;
  /** Messages actually handed to the provider this tick (status=sent). */
  drained: number;
  /** Due queued messages selected for release before per-row outcomes. */
  dueMessagesSelected: number;
  /** True when at least one due queued message remains behind the selected page. */
  drainLimitHit: boolean;
  /** Per-outcome tally of every release attempt, blocked ones included. */
  drainOutcomes: Record<string, number>;
  /** Stale provider attempts failed without re-sending. */
  stalePendingFailed: number;
  budgetExhausted: boolean;
}> {
  const budgetMs = opts.budgetMs ?? TICK_BUDGET_MS;
  const drainLimit = opts.drainLimit ?? DRAIN_BATCH_SIZE;
  const startedAt = Date.now();
  const withinBudget = () => Date.now() - startedAt < budgetMs;
  let budgetExhausted = false;

  const nowIso = new Date().toISOString();
  const outcomes: Record<string, number> = {};
  let processed = 0;
  type DueEnrollment = Parameters<typeof processEnrollmentTick>[1] & {
    next_run_at: string | null;
  };
  type DueCursor = Pick<DueEnrollment, "next_run_at" | "id">;

  /**
   * Defence in depth for the Norma hold: a lead with an open Norma call
   * request must not send, whatever its enrollment says. The request already
   * pauses the enrollment, so a held row here is an anomaly. If the hold read
   * fails (including the brief new-code/old-schema window before the
   * migration lands) this reports and does not block the tick: the pause is
   * the primary control and the schedule must keep running.
   */
  const heldPropertyIds = async (rows: DueEnrollment[]): Promise<Set<string>> => {
    const ids = [...new Set(rows.map((row) => row.property_id).filter(Boolean))];
    if (ids.length === 0) return new Set();
    const { data, error } = await supabase
      .from("norma_call_requests")
      .select("property_id")
      .in("property_id", ids)
      .in("status", [...NORMA_OPEN_STATUSES]);
    if (error) {
      // Table missing (deployed ahead of the migration): there are no holds.
      if (error.code === "PGRST205" || error.code === "42P01") return new Set();
      reportError(new Error(`norma hold lookup failed: ${error.message}`), {
        tags: { surface: "cron_sequence_tick_norma_hold" },
      });
      return new Set();
    }
    return new Set((data ?? []).map((row) => row.property_id));
  };

  const fetchDuePage = async (cursor: DueCursor | null): Promise<DueEnrollment[]> => {
    let pageCursor = cursor;
    for (;;) {
      const rows = await fetchRawDuePage(pageCursor);
      const held = await heldPropertyIds(rows);
      const runnable = held.size === 0 ? rows : rows.filter((row) => !held.has(row.property_id));
      if (runnable.length > 0 || rows.length < BATCH_SIZE || !withinBudget()) return runnable;
      // A whole page was held: look at the next one rather than ending the tick.
      const last = rows[rows.length - 1]!;
      pageCursor = { next_run_at: last.next_run_at, id: last.id };
    }
  };

  const fetchRawDuePage = async (cursor: DueCursor | null): Promise<DueEnrollment[]> => {
    let query = supabase
      .from("sequence_enrollments")
      .select(
        "id, org_id, sequence_id, property_id, contact_id, current_step_index, enrolled_by_user_id, status, next_run_at",
      )
      .eq("status", "active")
      .not("next_run_at", "is", null)
      .lte("next_run_at", nowIso);
    if (cursor) {
      query = query.or(
        `next_run_at.gt.${cursor.next_run_at},and(next_run_at.eq.${cursor.next_run_at},id.gt.${cursor.id})`,
      );
    }
    const { data, error } = await query
      .order("next_run_at", { ascending: true })
      .order("id", { ascending: true })
      .limit(BATCH_SIZE);
    if (error) throw new Error(`fetch due enrollments failed: ${error.message}`);
    return (data ?? []) as DueEnrollment[];
  };

  // Routing v2 flag-off rollback (BUILD-PLAN 13.3): stop v2 enrollments / cancel pending v2
  // intents whose slice is off, before any send. Best effort: never blocks the legacy tick.
  await stopDisabledRoutingV2(supabase);

  let due = await fetchDuePage(null);
  let cursor: DueCursor | null = null;
  let lookaheadRows = 0;
  let scanningRetainedPage = false;
  let stopFairnessScan = false;

  while (due.length > 0 && !stopFairnessScan) {
    let pageAllRetained = due.length === BATCH_SIZE;
    for (const enrollment of due) {
      if (!withinBudget()) {
        budgetExhausted = true;
        stopFairnessScan = true;
        break;
      }
      let outcome: Awaited<ReturnType<typeof processEnrollmentTick>>;
      try {
        outcome = await processEnrollmentTick(supabase, enrollment);
      } catch (error) {
        // Keep the claim's unknown state intact: a throw may have occurred
        // after the provider-intent fence, so this worker must never infer a
        // safe retry. Isolate the row so one malformed/template/provider
        // failure cannot abort the rest of the due batch.
        reportError(error, {
          tags: { surface: "cron_sequence_tick_enrollment" },
          extra: { enrollmentId: enrollment.id },
        });
        outcome = {
          status: "failed",
          enrollmentId: enrollment.id,
          message: error instanceof Error ? error.message : "sequence tick failed",
        };
      }
      outcomes[outcome.status] = (outcomes[outcome.status] ?? 0) + 1;
      processed += 1;
      cursor = { next_run_at: enrollment.next_run_at, id: enrollment.id };

      if (outcome.status !== "skipped_already_claimed") {
        pageAllRetained = false;
        // Once a lookahead reaches independent work, leave the rest of that
        // page for the next tick; only retained claims may be inspected past
        // the normal batch boundary.
        if (scanningRetainedPage) {
          stopFairnessScan = true;
          break;
        }
      }
      if (scanningRetainedPage) {
        lookaheadRows += 1;
        if (lookaheadRows >= RETAINED_CLAIM_LOOKAHEAD_ROWS) {
          stopFairnessScan = true;
          break;
        }
      }
    }

    if (
      stopFairnessScan ||
      !pageAllRetained ||
      due.length < BATCH_SIZE ||
      lookaheadRows >= RETAINED_CLAIM_LOOKAHEAD_ROWS ||
      !cursor
    ) {
      break;
    }
    if (!withinBudget()) {
      budgetExhausted = true;
      break;
    }
    const nextPage = await fetchDuePage(cursor);
    if (nextPage.length === 0) break;
    due = nextPage;
    scanningRetainedPage = true;
  }

  const stalePendingFailed = await failStalePendingProviderAttempts(
    supabase,
    Date.now(),
  );
  if (stalePendingFailed > 0) {
    // The provider outcome is unknown, so recovery deliberately never
    // re-sends. Report only rows actually transitioned by this sweep;
    // repeat runs cannot alert again for the same message.
    reportError(new Error("SMS provider attempts expired with unknown outcome"), {
      tags: {
        surface: "cron_sequence_tick_provider_attempt_recovery",
        kind: "stale_pending_terminal",
      },
      extra: { count: stalePendingFailed },
    });
  }

  // Drain scheduled queued messages — release any row where
  // scheduled_for <= now. Consent + quiet-hours are re-checked at
  // release time; unreleasable messages (opted-out, quiet hours) are
  // left queued for the next tick. Stops at the time budget so the
  // platform never kills us mid-release; whatever is left stays
  // cleanly `queued` for the next tick. Campaign texts are released
  // separately below, at their own pace, so a campaign backlog never takes
  // these slots.
  const { data: dueMessagesPage, error: dueMessagesError } = await supabase
    .from("messages")
    .select("id")
    .eq("status", "queued")
    .is("campaign_id", null)
    .lte("scheduled_for", nowIso)
    .not("scheduled_for", "is", null)
    .order("scheduled_for", { ascending: true })
    .limit(drainLimit + 1);

  if (dueMessagesError) {
    throw new Error(`fetch due queued messages failed: ${dueMessagesError.message}`);
  }

  const dueMessages = (dueMessagesPage ?? []).slice(0, drainLimit);
  const drainLimitHit = (dueMessagesPage?.length ?? 0) > drainLimit;

  let drained = 0;
  const drainOutcomes: Record<string, number> = {};
  for (const msg of dueMessages ?? []) {
    if (!withinBudget()) {
      budgetExhausted = true;
      break;
    }
    const outcome = await releaseQueuedMessage(supabase, msg.id);
    drainOutcomes[outcome.status] = (drainOutcomes[outcome.status] ?? 0) + 1;
    if (outcome.status === "sent") {
      drained += 1;
    } else if (outcome.status === "db_error") {
      reportError(new Error(outcome.error), {
        tags: { surface: "cron_sequence_tick_drain_release" },
        extra: { messageId: msg.id, outcomeStatus: outcome.status },
      });
    } else if (outcome.status === "blocked_quiet_hours") {
      // Quiet-hours rows become sendable later — defer them out of the
      // due-window so they stop occupying oldest-first head slots.
      // Guarded on status so we never touch a row another worker
      // resolved in the meantime.
      await supabase
        .from("messages")
        .update({
          scheduled_for: new Date(Date.now() + BLOCKED_DEFER_MS).toISOString(),
        })
        .eq("id", msg.id)
        .eq("status", "queued");
    } else if (
      outcome.status === "blocked_no_consent" ||
      outcome.status === "blocked_terminal_dispo"
    ) {
      // Opted-out or terminal-disposition rows can never send —
      // terminal-fail instead of deferring forever, so queued counts /
      // drain ETA stay truthful and the row surfaces in failed-today.
      await failQueuedMessage(
        supabase,
        msg.id,
        `${outcome.reason} (failed by sequence-tick drain).`,
      );
    }
  }

  const campaigns = await drainCampaignMessages(supabase, {
    remainingMs: () => budgetMs - (Date.now() - startedAt),
    limit: drainLimit,
    deferMs: BLOCKED_DEFER_MS,
    sleep: opts.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms))),
  });
  for (const [status, count] of Object.entries(campaigns.outcomes)) {
    drainOutcomes[status] = (drainOutcomes[status] ?? 0) + count;
  }
  drained += campaigns.outcomes.sent ?? 0;

  return {
    processed,
    outcomes,
    drained,
    dueMessagesSelected: dueMessages.length + campaigns.attempts,
    drainLimitHit,
    drainOutcomes,
    stalePendingFailed,
    budgetExhausted,
  };
}

async function failStalePendingProviderAttempts(
  supabase: ReturnType<typeof createServiceRoleClient>,
  nowMs: number,
): Promise<number> {
  const cutoffIso = new Date(nowMs - PROVIDER_PENDING_STALE_MS).toISOString();
  const { data, error } = await supabase
    .from("messages")
    .select("id, metadata")
    .eq("status", "pending")
    .eq("channel", "sms")
    .eq("direction", "outbound")
    .not("metadata->providerAttempt->>pendingAt", "is", null)
    .lte("metadata->providerAttempt->>pendingAt", cutoffIso)
    .order("metadata->providerAttempt->>pendingAt", { ascending: true })
    .limit(DRAIN_BATCH_SIZE);

  if (error) {
    throw new Error(`fetch stale pending messages failed: ${error.message}`);
  }

  let failed = 0;
  for (const row of data ?? []) {
    const pendingAt = readProviderAttemptPendingAt(row.metadata);
    if (pendingAt == null || nowMs - pendingAt.getTime() < PROVIDER_PENDING_STALE_MS) continue;
    const metadata =
      row.metadata && typeof row.metadata === "object" && !Array.isArray(row.metadata)
        ? row.metadata
        : {};
    const { data: updated, error: updateError } = await supabase
      .from("messages")
      .update({
        status: "failed",
        failed_at: new Date(nowMs).toISOString(),
        error_message:
          "Provider attempt stayed pending past the recovery window; failed without re-sending to avoid duplicate SMS.",
        metadata: {
          ...metadata,
          providerAttempt: {
            ...(isRecord(metadata.providerAttempt) ? metadata.providerAttempt : {}),
            terminal: true,
            recoveredAt: new Date(nowMs).toISOString(),
            recoveryReason: "stale_pending_provider_attempt",
          },
        } as Json,
      })
      .eq("id", row.id)
      .eq("status", "pending")
      .select("id")
      .maybeSingle();
    if (updateError) {
      throw new Error(`fail stale pending message failed: ${updateError.message}`);
    }
    if (updated) failed += 1;
  }
  return failed;
}

function readProviderAttemptPendingAt(metadata: Json | null): Date | null {
  if (!isRecord(metadata)) return null;
  const attempt = metadata.providerAttempt;
  if (!isRecord(attempt) || typeof attempt.pendingAt !== "string") return null;
  const pendingAt = new Date(attempt.pendingAt);
  return Number.isNaN(pendingAt.getTime()) ? null : pendingAt;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export async function GET(request: Request) {
  return handle(request);
}

export async function POST(request: Request) {
  return handle(request);
}

async function stopDisabledRoutingV2(supabase: { rpc: unknown }): Promise<void> {
  if (typeof supabase.rpc !== "function") return;
  try {
    const rpc = supabase.rpc as (fn: string, args?: Record<string, unknown>) => Promise<{ error: { code?: string; message: string } | null } | undefined>;
    // 1. Durable claim reconcile (a crash between the provider call and the claim close).
    // 2. Flag-off rollback.
    for (const fn of ["routing_v2_reconcile_claims", "routing_v2_stop_disabled"]) {
      const res = await rpc.call(supabase, fn, {});
      const error = res?.error;
      // Deployed ahead of the migration: nothing to do.
      if (error && error.code !== "PGRST202" && error.code !== "42883") {
        reportError(new Error(`routing v2 ${fn} failed: ${error.message}`), {
          tags: { surface: "cron_sequence_tick_routing_v2_stop" },
        });
      }
    }
  } catch (err) {
    reportError(err, { tags: { surface: "cron_sequence_tick_routing_v2_stop" } });
  }
}
