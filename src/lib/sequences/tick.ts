import type { SupabaseClient } from "@supabase/supabase-js";

import { testBarrier } from "@/lib/testing/test-barriers";
import {
  sendSmsToContact,
  type SequenceAttemptOutcome,
} from "@/lib/messaging/send";
import { reportError } from "@/lib/errors/report";
import { shouldSuppressAutomatedSend } from "@/lib/messaging/suppression";
import type { Database } from "@/lib/supabase/types";
import { pickFromPool } from "@/lib/templates/pool";

import { delayToDate } from "./delays";
import { applyOptOut } from "./opt-out";
import { evaluatePause } from "./pause-rules";
import { renderTemplate } from "./render";
import { loadTemplateVars } from "./template-vars";
import { rapidOfferBlocksSend } from "@/lib/templates/rapid-offer";
import { processVoicemailDropStep } from "./voicemail-drop-step";
import { hasSlotToken } from "./routing-v2/slot-time";
import {
  loadRoutingV2Key,
  routingV2AdvanceAfterSend,
  routingV2ClaimDripSend,
  routingV2MarkDripClaimSent,
  routingV2RecordProviderOutcome,
  routingV2TickGate,
} from "./routing-v2/tick-gate";

const FIRST_TOUCH_SENDER_PAUSE_REASON =
  "no approved sender for first-touch sequence send";
/** The number this seller already knows is not active; the drip holds rather than switch numbers. */
const ESTABLISHED_SENDER_PAUSE_REASON = "established_sender_unavailable";

/**
 * Single-enrollment processor — called by the `/api/cron/sequence-tick`
 * endpoint in a loop over due rows. Each call is idempotent: it claims
 * the current step via `sequence_step_runs` unique index, and a
 * concurrent tick claiming the same row sees a 23505 and returns early.
 *
 * The flow for one enrollment:
 *   1. Load the current step.
 *   2. Re-check the property's status against pause rules — if the
 *      status moved to terminal / acquisition-active since `next_run_at`
 *      was scheduled, pause without firing.
 *   3. Claim the fire via `sequence_step_runs` ON CONFLICT DO NOTHING.
 *   4. For send_sms: call `sendSmsToContact` (which enforces consent +
 *      quiet hours). Branch on its outcome:
 *        - `sent` / `queued` → advance, stamp message_id on the run row.
 *        - `blocked_quiet_hours` → reschedule +N hours, retire the claim only through a proof-gated update
 *           so the next tick can re-fire after the window opens.
 *        - `blocked_no_consent` → mark enrollment opted_out permanently.
 *        - `blocked_no_phone` → pause with reason.
 *        - other failure → mark the run row as failed, pause.
 *   5. For change_status: update the property, advance.
 *   6. Advance `current_step_index` to next step or mark `completed`.
 *
 * The return type is a short status the cron endpoint logs for audit.
 */

const CONSENT_UNAVAILABLE_RETRY_MS = 5 * 60 * 1000;
/** Consecutive consent_unavailable retirements on one step before the enrollment is paused for a human. */
const CONSENT_UNAVAILABLE_MAX_RETRIES = 12;

export type TickOutcome =
  | { status: "sent"; enrollmentId: string; stepIndex: number; messageId: string | null }
  | { status: "status_changed"; enrollmentId: string; stepIndex: number }
  | { status: "completed"; enrollmentId: string }
  | { status: "paused"; enrollmentId: string; reason: string }
  | { status: "rescheduled_quiet_hours"; enrollmentId: string; nextRunAt: string }
  | { status: "rescheduled_consent_unavailable"; enrollmentId: string; nextRunAt: string; reason: "consent_unavailable" }
  | { status: "skipped_already_claimed"; enrollmentId: string }
  | { status: "skipped_no_step"; enrollmentId: string }
  | { status: "voicemail_queued"; enrollmentId: string; stepIndex: number; dropId: string }
  | { status: "skipped_not_eligible"; enrollmentId: string; stepIndex: number; reason: string }
  | { status: "rescheduled_daily_cap"; enrollmentId: string; nextRunAt: string }
  | { status: "rescheduled_slot_window"; enrollmentId: string; nextRunAt: string }
  | { status: "rescheduled_provider_not_queued"; enrollmentId: string; nextRunAt: string }
  | { status: "failed"; enrollmentId: string; message: string };

/** A live provider attempt gets this long before requiring reconciliation. */
export const SEQUENCE_CLAIM_STALE_MS = 15 * 60_000;

type EnrollmentRow = {
  id: string;
  org_id: string;
  sequence_id: string;
  property_id: string;
  contact_id: string | null;
  current_step_index: number;
  enrolled_by_user_id: string | null;
  status: string;
};

export async function processEnrollmentTick(
  client: SupabaseClient<Database>,
  enrollment: EnrollmentRow,
): Promise<TickOutcome> {
  // 1. Load current step.
  const { data: step, error: stepErr } = await client
    .from("sequence_steps")
    .select("id, step_index, action_type, template_body, template_id, template_category, target_status, delay_after_previous_minutes, vm_media_id, vm_tts_body, vm_voice_id, vm_phone_line_id, vm_template_category")
    .eq("sequence_id", enrollment.sequence_id)
    .eq("step_index", enrollment.current_step_index)
    .maybeSingle();
  if (stepErr) {
    return { status: "failed", enrollmentId: enrollment.id, message: stepErr.message };
  }
  if (!step) {
    // No step at this index — enrollment has effectively completed. Mark it.
    const { data: completed, error: completionError } = await client
      .from("sequence_enrollments")
      .update({
        status: "completed",
        completed_at: new Date().toISOString(),
        next_run_at: null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", enrollment.id)
      .eq("status", "active")
      .eq("current_step_index", enrollment.current_step_index)
      .select("id")
      .maybeSingle();
    if (completionError || !completed) {
      return {
        status: "failed",
        enrollmentId: enrollment.id,
        message: completionError?.message ?? "enrollment changed before completion",
      };
    }
    // No automatic handoff at drip end (Master A-004): a finished v2 drip is plain completed.
    return { status: "completed", enrollmentId: enrollment.id };
  }

  // 2. Re-check property status against pause rules.
  const { data: property, error: propErr } = await client
    .from("properties")
    .select("status, state, address, outreach_dispo, is_dnc_locked")
    .eq("id", enrollment.property_id)
    .maybeSingle();
  if (propErr || !property) {
    return { status: "failed", enrollmentId: enrollment.id, message: propErr?.message ?? "property missing" };
  }

  if (property.is_dnc_locked) {
    const pauseError = await pauseEnrollment(client, enrollment.id, "dnc", true);
    if (pauseError) {
      return {
        status: "failed",
        enrollmentId: enrollment.id,
        message: pauseError,
      };
    }
    return {
      status: "paused",
      enrollmentId: enrollment.id,
      reason: "dnc",
    };
  }

  // Disqualifying outreach dispos pause sequences — either permanently
  // (opted out, DNC, bad number: SUPPRESSED_DISPOS) or resumably (a
  // human-owned outcome — nurture/callback_requested/booked_appointment —
  // via HUMAN_OWNED_DISPOS, folded in by shouldSuppressAutomatedSend). A
  // booked appointment reaching this far means the tick fired between
  // booking and the enrollment's own pause landing (best-effort, fired
  // from bookAppointment's post-RPC path) — this is the safety net that
  // still catches it.
  if (
    property.outreach_dispo &&
    shouldSuppressAutomatedSend({ outreachDispo: property.outreach_dispo })
  ) {
    const permanent = property.outreach_dispo === "dnc" || property.outreach_dispo === "opted_out";
    const pauseError = await pauseEnrollment(
      client,
      enrollment.id,
      property.outreach_dispo,
      permanent,
    );
    if (pauseError) {
      return {
        status: "failed",
        enrollmentId: enrollment.id,
        message: pauseError,
      };
    }
    return {
      status: "paused",
      enrollmentId: enrollment.id,
      reason: property.outreach_dispo,
    };
  }

  const pauseDecision = evaluatePause({
    type: "status_change",
    newStatus: property.status,
  });
  if (pauseDecision.shouldPause) {
    const pauseError = await pauseEnrollment(
      client,
      enrollment.id,
      pauseDecision.reason ?? "status_change",
      pauseDecision.permanent,
    );
    if (pauseError) {
      return {
        status: "failed",
        enrollmentId: enrollment.id,
        message: pauseError,
      };
    }
    return {
      status: "paused",
      enrollmentId: enrollment.id,
      reason: pauseDecision.reason ?? "unknown",
    };
  }

  // 2b. Routing v2 drips only (legacy sequences pass straight through): send-time re-check of
  // flags + eligibility + takeover + suppression, and the booking texts' dynamic slot time.
  let routingV2SlotLabel: string | null = null;
  let routingV2Gate;
  try {
    routingV2Gate = await routingV2TickGate(client, {
      enrollmentId: enrollment.id,
      sequenceId: enrollment.sequence_id,
      stepId: step.id,
      actionType: step.action_type,
      templateBody: step.template_body,
      propertyId: enrollment.property_id,
      propertyState: property.state,
    });
  } catch (err) {
    return { status: "failed", enrollmentId: enrollment.id, message: err instanceof Error ? err.message : String(err) };
  }
  await testBarrier("tick:after_send_check", { propertyId: enrollment.property_id, enrollmentId: enrollment.id });
  if (routingV2Gate.kind === "error") {
    return { status: "failed", enrollmentId: enrollment.id, message: routingV2Gate.message };
  }
  if (routingV2Gate.kind === "blocked" && routingV2Gate.reason === "reply_pending") {
    // A-2 F5: this v2 drip's own road reply is still queued. The drip stays active and looks
    // again a minute later; its step never goes out ahead of the reply.
    const { error: waitError } = await client
      .from("sequence_enrollments")
      .update({ next_run_at: new Date(Date.now() + REPLY_PENDING_RETRY_MS).toISOString(), updated_at: new Date().toISOString() })
      .eq("id", enrollment.id)
      .eq("status", "active")
      .eq("current_step_index", enrollment.current_step_index);
    if (waitError) return { status: "failed", enrollmentId: enrollment.id, message: waitError.message };
    return routingV2BlockedOutcome(enrollment.id, step.step_index, routingV2Gate.reason);
  }
  if (routingV2Gate.kind === "blocked") {
    return routingV2BlockedOutcome(enrollment.id, step.step_index, routingV2Gate.reason);
  }
  if (routingV2Gate.kind === "hold") {
    // Needs a person (seller time zone not confirmed): never guess, never send. Own hold
    // reason "timezone_unconfirmed" (Couldn't send in Needs person).
    const pauseError = await pauseEnrollment(client, enrollment.id, routingV2Gate.reason, false);
    if (pauseError) return { status: "failed", enrollmentId: enrollment.id, message: pauseError };
    return { status: "paused", enrollmentId: enrollment.id, reason: `routing_v2_${routingV2Gate.reason}` };
  }
  if (routingV2Gate.kind === "wait") {
    const nextRunAt = routingV2Gate.nextRunAt.toISOString();
    const { data: waited, error: waitError } = await client
      .from("sequence_enrollments")
      .update({ next_run_at: nextRunAt, updated_at: new Date().toISOString() })
      .eq("id", enrollment.id)
      .eq("status", "active")
      .eq("current_step_index", enrollment.current_step_index)
      .select("id")
      .maybeSingle();
    if (waitError || !waited) {
      return {
        status: "failed",
        enrollmentId: enrollment.id,
        message: waitError?.message ?? "Enrollment changed before slot-window reschedule",
      };
    }
    return { status: "rescheduled_slot_window", enrollmentId: enrollment.id, nextRunAt };
  }
  const isRoutingV2 = routingV2Gate.kind === "send";
  if (routingV2Gate.kind === "send") routingV2SlotLabel = routingV2Gate.slotLabel;

  // 3. Claim the fire. Double-fire safety via unique (enrollment_id, step_id).
  const { data: claim, error: claimErr } = await client
    .from("sequence_step_runs")
    .insert({
      enrollment_id: enrollment.id,
      step_id: step.id,
      scheduled_for: new Date().toISOString(),
      attempt_outcome: "not_attempted",
    })
    .select("id")
    .single();
  if (claimErr) {
    if (claimErr.code === "23505") {
      const { data: existingClaim, error: existingClaimError } = await client
        .from("sequence_step_runs")
        .select("id")
        .eq("enrollment_id", enrollment.id)
        .eq("step_id", step.id)
        .eq("claim_active", true)
        .maybeSingle();
      if (existingClaimError || !existingClaim) {
        return {
          status: "failed",
          enrollmentId: enrollment.id,
          message: existingClaimError?.message ?? "active sequence claim disappeared",
        };
      }
      const { data: staleResult, error: staleError } = await client.rpc(
        "retire_stale_sequence_claim",
        {
          p_enrollment_id: enrollment.id,
          p_step_id: step.id,
          p_claim_id: existingClaim.id,
          p_stale_before: new Date(Date.now() - SEQUENCE_CLAIM_STALE_MS).toISOString(),
        },
      );
      if (staleError) {
        return { status: "failed", enrollmentId: enrollment.id, message: staleError.message };
      }
      const staleOutcome = staleResult?.[0]?.outcome;
      if (staleOutcome === "retired") {
        return { status: "paused", enrollmentId: enrollment.id, reason: "provider_failed" };
      }
      if (staleOutcome === "reconciliation_required") {
        return {
          status: "paused",
          enrollmentId: enrollment.id,
          reason: "reconciliation_required",
        };
      }
      return { status: "skipped_already_claimed", enrollmentId: enrollment.id };
    }
    return { status: "failed", enrollmentId: enrollment.id, message: claimErr.message };
  }

  // 4 / 5. Execute action.
  if (step.action_type === "send_sms") {
    if (!enrollment.contact_id) {
      const runError = await markRunSkipped(client, claim.id, "no_phone");
      if (runError) {
        return failAfterRunWrite(
          client,
          enrollment.id,
          runError,
          "No-phone sequence bookkeeping failed",
        );
      }
      const pauseError = await pauseEnrollment(
        client,
        enrollment.id,
        "no_phone",
        false,
      );
      if (pauseError) {
        return { status: "failed", enrollmentId: enrollment.id, message: pauseError };
      }
      return { status: "paused", enrollmentId: enrollment.id, reason: "no_phone" };
    }
    const vars = await loadTemplateVars(client, {
      propertyId: enrollment.property_id,
      contactId: enrollment.contact_id,
    });
    if (routingV2SlotLabel) vars.slot_time = routingV2SlotLabel;

    // Load the sequence to honor its `append_opt_out` setting.
    const { data: seq } = await client
      .from("sequences")
      .select("append_opt_out")
      .eq("id", enrollment.sequence_id)
      .maybeSingle();
    const appendOptOut = seq?.append_opt_out ?? true;

    // Resolve the body source. A template reference takes precedence over
    // inline copy — they're mutually exclusive at write time. If the
    // referenced template was soft-deleted while the enrollment was in
    // flight, pause the enrollment with reason "template_missing" so the
    // author can fix it instead of silently looping on failure.
    let bodySource: string;
    if (step.template_id) {
        const { data: tmpl, error: tmplErr } = await client
          .from("sms_templates")
          .select("content")
          .eq("id", step.template_id)
          .eq("org_id", enrollment.org_id)
          .is("deleted_at", null)
          .maybeSingle();
      if (tmplErr) {
        const runError = await markRunSkipped(client, claim.id, "provider_failed");
        if (runError) {
          return failAfterRunWrite(client, enrollment.id, runError, "Template fetch bookkeeping failed");
        }
        return {
          status: "failed",
          enrollmentId: enrollment.id,
          message: `template_fetch: ${tmplErr.message}`,
        };
      }
      if (!tmpl) {
        const runError = await markRunSkipped(client, claim.id, "provider_failed");
        if (runError) {
          return failAfterRunWrite(client, enrollment.id, runError, "Missing-template bookkeeping failed");
        }
        const pauseError = await pauseEnrollment(
          client,
          enrollment.id,
          "template_missing",
          false,
        );
        if (pauseError) {
          return { status: "failed", enrollmentId: enrollment.id, message: pauseError };
        }
        return {
          status: "paused",
          enrollmentId: enrollment.id,
          reason: "template_missing",
        };
      }
      bodySource = tmpl.content;
    } else if (step.template_category) {
      const poolTemplate = await pickFromPool(
        client,
        enrollment.org_id,
        step.template_category,
        enrollment.id,
      );
      if (!poolTemplate) {
        const runError = await markRunSkipped(client, claim.id, "provider_failed");
        if (runError) {
          return failAfterRunWrite(client, enrollment.id, runError, "Template-pool bookkeeping failed");
        }
        const pauseError = await pauseEnrollment(
          client,
          enrollment.id,
          "step_misconfigured",
          false,
        );
        if (pauseError) {
          return { status: "failed", enrollmentId: enrollment.id, message: pauseError };
        }
        return {
          status: "paused",
          enrollmentId: enrollment.id,
          reason: "step_misconfigured",
        };
      }
      bodySource = poolTemplate.content;
    } else {
      bodySource = step.template_body ?? "";
    }

    // Defense-in-depth: schema check constraint
    // `sequence_steps_send_sms_body_xor` (migration 035) rejects rows that
    // would land here with an empty bodySource, but we re-check at runtime
    // in case the constraint was somehow bypassed (e.g. constraint dropped
    // via a hot-fix, or template content was hand-edited to whitespace).
    // Pause the enrollment with `step_misconfigured` so the author can fix
    // it instead of sending an empty SMS the provider would silently bill.
    if (!bodySource.trim()) {
      const runError = await markRunSkipped(client, claim.id, "provider_failed");
      if (runError) {
        return failAfterRunWrite(client, enrollment.id, runError, "Misconfigured-step bookkeeping failed");
      }
      const pauseError = await pauseEnrollment(
        client,
        enrollment.id,
        "step_misconfigured",
        false,
      );
      if (pauseError) {
        return { status: "failed", enrollmentId: enrollment.id, message: pauseError };
      }
      return {
        status: "paused",
        enrollmentId: enrollment.id,
        reason: "step_misconfigured",
      };
    }

    // A {{slot_time}} only has a value on a routing v2 send: never send it blank.
    if (!isRoutingV2 && hasSlotToken(bodySource)) {
      const runError = await markRunSkipped(client, claim.id, "provider_failed", "not_attempted", "slot_time outside routing v2");
      if (runError) {
        return failAfterRunWrite(client, enrollment.id, runError, "Slot-time bookkeeping failed");
      }
      const pauseError = await pauseEnrollment(client, enrollment.id, "step_misconfigured", false);
      if (pauseError) return { status: "failed", enrollmentId: enrollment.id, message: pauseError };
      return { status: "paused", enrollmentId: enrollment.id, reason: "step_misconfigured" };
    }

    // {{rapid_offer}} with no stored property value: never send a blank offer.
    if (rapidOfferBlocksSend(bodySource, vars)) {
      const runError = await markRunSkipped(client, claim.id, "provider_failed", "not_attempted", "rapid_offer has no property value");
      if (runError) {
        return failAfterRunWrite(client, enrollment.id, runError, "Rapid-offer bookkeeping failed");
      }
      const pauseError = await pauseEnrollment(client, enrollment.id, "step_misconfigured", false);
      if (pauseError) return { status: "failed", enrollmentId: enrollment.id, message: pauseError };
      return { status: "paused", enrollmentId: enrollment.id, reason: "step_misconfigured" };
    }

    const rendered = renderTemplate(bodySource, vars);
    const finalBody = applyOptOut(rendered, {
      append_opt_out: appendOptOut,
      // Seed the rotation with the claim id so a retry picks the same variant.
      seed: claim.id,
    });

    // Routing v2: atomic check-and-claim under the property lock, immediately before the send.
    // A reply transition after this point cancels the claim and retires the enrollment, which
    // the provider fence inside sendSmsToContact (authorize_sequence_provider_attempt) refuses.
    if (isRoutingV2) {
      const v2Claim = await routingV2ClaimDripSend(client, enrollment.id, claim.id);
      if (!v2Claim.ok) {
        const skipReason =
          v2Claim.reason === "suppressed"
            ? "consent_revoked"
            : v2Claim.reason === "person_took_over"
              ? "paused"
              : "not_eligible";
        const runError = await markRunSkipped(client, claim.id, skipReason, "not_attempted", v2Claim.reason);
        if (runError) {
          return failAfterRunWrite(client, enrollment.id, runError, "Routing v2 claim bookkeeping failed");
        }
        if (v2Claim.error) {
          return { status: "failed", enrollmentId: enrollment.id, message: v2Claim.reason };
        }
        return routingV2BlockedOutcome(enrollment.id, step.step_index, v2Claim.reason);
      }
    }

    const outcome = await sendSmsToContact(client, {
      origin: "automated",
      contactId: enrollment.contact_id,
      propertyId: enrollment.property_id,
      body: finalBody,
      requireStickyFrom: true,
      allowDefaultFromWhenNoSticky: true,
      requiresOpeningIdentity:
        step.step_index === 0 && step.template_category === "Opener - Homeowner",
      // Provenance stamp: the AI responder reads this to tell a drip tick
      // from a conversational reply without joining sequence_step_runs.
      metadata: { generated_by: "sequence_tick", sequence_enrollment_id: enrollment.id },
      sequenceContext: {
        enrollmentId: enrollment.id,
        stepId: step.id,
        claimId: claim.id,
      },
    });

    // Routing v2: close the claim with the provider outcome IMMEDIATELY, for every outcome that
    // may have reached the seller (accepted, or accepted-but-receipt-failed, or unknown), so a
    // failed write or a reply landing before the bookkeeping can never report it as cancelled.
    // Provider definitely not reached -> "not_sent" (terminal), so no claim is left open.
    // R5: record the provider acceptance on the claim itself FIRST (own small write, before the
    // run write), so a failed run write can never make this send look like a no-attempt. If
    // this write fails too, the claim stays open and the reconcile reads the run's provider
    // intent (unknown + message id) -> 'unknown', never 'not_sent'.
    if (isRoutingV2 && (outcome.status === "sent" || outcome.status === "queued")) {
      const recordError = await routingV2RecordProviderOutcome(client, claim.id, "accepted", outcome.messageId ?? null);
      if (recordError) reportError(new Error(recordError), { tags: { context: "routing_v2_record_provider_outcome" }, extra: { enrollmentId: enrollment.id } });
    }
    // sent/queued are closed together with the advance (one RPC, below); every other outcome
    // is closed here.
    const v2ClaimOutcome =
      isRoutingV2 && outcome.status !== "sent" && outcome.status !== "queued"
        ? (routingV2ProviderClaimOutcome(outcome) ?? "not_sent")
        : null;
    // Accepted-but-receipt-failed: record the acceptance first (R7: 'sent' needs it).
    if (v2ClaimOutcome === "sent") {
      const recordError = await routingV2RecordProviderOutcome(client, claim.id, "accepted", "messageId" in outcome ? outcome.messageId ?? null : null);
      if (recordError) reportError(new Error(recordError), { tags: { context: "routing_v2_record_provider_outcome" }, extra: { enrollmentId: enrollment.id } });
    }
    const v2ClaimCloseError = v2ClaimOutcome
      ? await routingV2MarkDripClaimSent(client, claim.id, v2ClaimOutcome)
      : null;

    switch (outcome.status) {
      case "sent":
      case "queued": {
        const messageId = outcome.messageId;
        const { data: runWrite, error: runError } = await client
          .from("sequence_step_runs")
          .update({
            run_at: new Date().toISOString(),
            message_id: messageId,
            attempt_outcome: "accepted",
            failure_reason: null,
          })
          .eq("id", claim.id)
          .select("id")
          .maybeSingle();
        // The message has already been accepted. Keep the unique claim even
        // on bookkeeping failure: releasing it could send the same SMS twice.
        if (runError || !runWrite) {
          const pauseError = await pauseEnrollment(
            client,
            enrollment.id,
            "reconciliation_required",
            false,
          );
          return {
            status: "failed",
            enrollmentId: enrollment.id,
            message: `Message ${messageId} accepted; run write failed: ${runError?.message ?? "no run row updated"}${pauseError ? `; ${pauseError}` : ""}`,
          };
        }
        // Routing v2: advance, or complete (+ chain, only if a migration ever configures a next
        // drip; none does today) in one transaction, so nothing is lost after completion.
        // Legacy drips keep advanceEnrollment exactly as before.
        const advanceError = isRoutingV2
          ? await routingV2AdvanceAfterSend(client, enrollment.id, step.step_index, claim.id)
          : await advanceEnrollment(client, enrollment.id, enrollment.sequence_id, step.step_index);
        if (advanceError) {
          const pauseError = await pauseEnrollment(
            client,
            enrollment.id,
            "reconciliation_required",
            false,
          );
          return {
            status: "failed",
            enrollmentId: enrollment.id,
            message: `Message ${messageId} accepted; ${advanceError}${pauseError ? `; ${pauseError}` : ""}`,
          };
        }
        return {
          status: "sent",
          enrollmentId: enrollment.id,
          stepIndex: step.step_index,
          messageId: messageId ?? null,
        };
      }
      case "blocked_fresh_state_unavailable": {
        // Transient consent/suppression read failure: nothing was sent and the
        // provider did not fail. Record the step as not attempted with reason
        // consent_unavailable, leave the enrollment active and retry next tick.
        // (skipped_reason is CHECK-constrained, so the reason lives in
        // failure_reason / recovery_action.)
        const retryAt = new Date(Date.now() + CONSENT_UNAVAILABLE_RETRY_MS);
        const { data: retiredClaim, error: retireError } = await client
          .from("sequence_step_runs")
          .update({
            claim_active: false,
            run_at: new Date().toISOString(),
            skipped_reason: null,
            attempt_outcome: "not_attempted",
            failure_reason: "consent_unavailable",
            recovery_action: "consent_unavailable_deferred",
            recovery_evidence: "consent/suppression state could not be read; no provider attempt was made",
          })
          .eq("id", claim.id)
          .eq("claim_active", true)
          .eq("attempt_outcome", "not_attempted")
          .select("id")
          .maybeSingle();
        if (retireError || !retiredClaim) {
          return failAfterRunWrite(
            client,
            enrollment.id,
            retireError?.message ?? "consent-unavailable claim changed before retirement",
            "Consent-unavailable claim bookkeeping failed",
          );
        }
        // Consecutive consent-check attempts on this step. A step advances only
        // after a successful run, so rows are scoped to enrollment+step. Rows
        // before the latest attempt that reached past the consent check (any
        // outcome other than not_attempted, e.g. a provider failure) do not
        // count, quiet-hours retirements (not_attempted) are ignored entirely,
        // and `resume_sequence_enrollment` relabels earlier deferred rows so an
        // earlier outage never counts toward a later one. Only rows still
        // labelled consent_unavailable_deferred are counted; this row is
        // already retired, so it is included.
        // Fail closed: if the budget cannot be read, pause rather than retry
        // without a bound.
        const { data: boundaryRows, error: boundaryError } = await client
          .from("sequence_step_runs")
          .select("created_at")
          .eq("enrollment_id", enrollment.id)
          .eq("step_id", step.id)
          .neq("attempt_outcome", "not_attempted")
          .order("created_at", { ascending: false })
          .limit(1);
        let countQuery = client
          .from("sequence_step_runs")
          .select("id", { count: "exact", head: true })
          .eq("enrollment_id", enrollment.id)
          .eq("step_id", step.id)
          .eq("recovery_action", "consent_unavailable_deferred");
        const boundaryAt = (boundaryRows ?? [])[0]?.created_at;
        if (boundaryAt) countQuery = countQuery.gt("created_at", boundaryAt);
        const { count: retiredCount, error: countError } = boundaryError
          ? { count: null, error: boundaryError }
          : await countQuery;
        const budgetUnverifiable = Boolean(boundaryError || countError || retiredCount === null);
        if (budgetUnverifiable || (retiredCount ?? 0) >= CONSENT_UNAVAILABLE_MAX_RETRIES) {
          const pauseError = await pauseEnrollment(client, enrollment.id, "consent_unavailable", false);
          const message = budgetUnverifiable
            ? `Consent/suppression retry budget could not be verified on step ${step.step_index} (${(boundaryError ?? countError)?.message ?? "no count returned"}); enrollment paused${pauseError ? `; ${pauseError}` : ""}`
            : `Consent/suppression state unreadable for ${retiredCount} consecutive checks on step ${step.step_index}; enrollment paused${pauseError ? `; ${pauseError}` : ""}`;
          reportError(new Error(message), {
            tags: { surface: "sequence_tick_consent_unavailable_cap" },
          });
          if (pauseError) return { status: "failed", enrollmentId: enrollment.id, message };
          return { status: "paused", enrollmentId: enrollment.id, reason: "consent_unavailable" };
        }
        const { data: deferred, error: deferError } = await client
          .from("sequence_enrollments")
          .update({
            next_run_at: retryAt.toISOString(),
            updated_at: new Date().toISOString(),
          })
          .eq("id", enrollment.id)
          .eq("status", "active")
          .eq("current_step_index", enrollment.current_step_index)
          .select("id")
          .maybeSingle();
        if (deferError || !deferred) {
          return {
            status: "failed",
            enrollmentId: enrollment.id,
            message: deferError?.message ?? "Enrollment changed before consent-unavailable retry was scheduled",
          };
        }
        return {
          status: "rescheduled_consent_unavailable",
          enrollmentId: enrollment.id,
          nextRunAt: retryAt.toISOString(),
          reason: "consent_unavailable",
        };
      }
      case "blocked_quiet_hours": {
        // Don't advance; retire only this proven no-attempt claim so we can retry after quiet hours.
        // +10h is a safe approximation that always
        // crosses the 21:00 → 08:00 gap on a US timezone (precise
        // "next 08:00 local" optimization deferred; see TODO).
        // TODO: compute exact next 08:00 local from property.state zone.
        const nextRunAt = new Date(Date.now() + 10 * 60 * 60 * 1000);
        const { data: retiredQuietClaim, error: quietClaimError } = await client
          .from("sequence_step_runs")
          .update({
            claim_active: false,
            run_at: new Date().toISOString(),
            skipped_reason: "quiet_hours",
            attempt_outcome: "not_attempted",
            recovery_action: "quiet_hours_deferred",
            recovery_evidence: "provider was not authorized during quiet hours",
          })
          .eq("id", claim.id)
          .eq("claim_active", true)
          .eq("attempt_outcome", "not_attempted")
          .select("id")
          .maybeSingle();
        if (quietClaimError || !retiredQuietClaim) {
          return failAfterRunWrite(
            client,
            enrollment.id,
            quietClaimError?.message ?? "quiet-hours claim changed before retirement",
            "Quiet-hours claim bookkeeping failed",
          );
        }
        const { data: rescheduled, error: rescheduleError } = await client
          .from("sequence_enrollments")
          .update({
            next_run_at: nextRunAt.toISOString(),
            updated_at: new Date().toISOString(),
          })
          .eq("id", enrollment.id)
          .eq("status", "active")
          .eq("current_step_index", enrollment.current_step_index)
          .select("id")
          .maybeSingle();
        if (rescheduleError || !rescheduled) {
          return {
            status: "failed",
            enrollmentId: enrollment.id,
            message:
              rescheduleError?.message ??
              "Enrollment changed before quiet-hours reschedule",
          };
        }
        return {
          status: "rescheduled_quiet_hours",
          enrollmentId: enrollment.id,
          nextRunAt: nextRunAt.toISOString(),
        };
      }
      case "blocked_no_consent": {
        const runError = await markRunSkipped(client, claim.id, "consent_revoked", "definitively_rejected");
        if (runError) {
          return failAfterRunWrite(client, enrollment.id, runError, "Consent-revocation bookkeeping failed");
        }
        const pauseError = await pauseEnrollment(
          client,
          enrollment.id,
          "consent_revoked",
          true,
        );
        if (pauseError) {
          return { status: "failed", enrollmentId: enrollment.id, message: pauseError };
        }
        return { status: "paused", enrollmentId: enrollment.id, reason: "consent_revoked" };
      }
      case "blocked_terminal_dispo":
      case "blocked_automated_suppressed": {
        const runError = await markRunSkipped(client, claim.id, "paused", "definitively_rejected");
        if (runError) {
          return failAfterRunWrite(client, enrollment.id, runError, "Suppression bookkeeping failed");
        }
        const permanent =
          outcome.source === "consent_state" ||
          outcome.source === "sms_opted_out" ||
          outcome.source === "do_not_contact" ||
          outcome.source === "phone_suppression" ||
          outcome.outreachDispo === "dnc" ||
          outcome.outreachDispo === "opted_out";
        const pauseError = await pauseEnrollment(
          client,
          enrollment.id,
          permanent ? "consent_revoked" : "terminal_dispo",
          permanent,
        );
        if (pauseError) {
          return { status: "failed", enrollmentId: enrollment.id, message: pauseError };
        }
        return { status: "paused", enrollmentId: enrollment.id, reason: "terminal_dispo" };
      }
      case "blocked_no_phone":
      case "contact_not_found": {
        const runError = await markRunSkipped(client, claim.id, "no_phone", "definitively_rejected");
        if (runError) {
          return failAfterRunWrite(client, enrollment.id, runError, "No-phone bookkeeping failed");
        }
        const pauseError = await pauseEnrollment(
          client,
          enrollment.id,
          "no_phone",
          false,
        );
        if (pauseError) {
          return { status: "failed", enrollmentId: enrollment.id, message: pauseError };
        }
        return { status: "paused", enrollmentId: enrollment.id, reason: "no_phone" };
      }
      case "blocked_no_approved_sender": {
        const pauseReason =
          outcome.senderSource === "established"
            ? ESTABLISHED_SENDER_PAUSE_REASON
            : FIRST_TOUCH_SENDER_PAUSE_REASON;
        const runError = await markRunSkipped(client, claim.id, "provider_failed", "not_attempted");
        if (runError) {
          return failAfterRunWrite(client, enrollment.id, runError, "Sender-selection bookkeeping failed");
        }
        const pauseError = await pauseEnrollment(
          client,
          enrollment.id,
          pauseReason,
          false,
        );
        if (pauseError) {
          return { status: "failed", enrollmentId: enrollment.id, message: pauseError };
        }
        return {
          status: "paused",
          enrollmentId: enrollment.id,
          reason: pauseReason,
        };
      }
      case "blocked_sequence_authorization": {
        const runError = await markRunSkipped(
          client,
          claim.id,
          "provider_failed",
          outcome.attemptOutcome,
          outcome.reason,
        );
        if (runError) {
          return failAfterRunWrite(client, enrollment.id, runError, "Sequence-authorization bookkeeping failed");
        }
        const pauseError = await pauseEnrollment(
          client,
          enrollment.id,
          outcome.attemptOutcome === "definitively_rejected"
            ? "provider_failed"
            : "reconciliation_required",
          false,
        );
        if (pauseError) {
          return { status: "failed", enrollmentId: enrollment.id, message: pauseError };
        }
        return { status: "paused", enrollmentId: enrollment.id, reason: outcome.reason };
      }
      case "provider_unknown":
      case "provider_failed":
      case "blocked_provider_off":
      case "property_not_found":
      case "db_error":
      default: {
        const deliveryOutcome: SequenceAttemptOutcome =
          outcome.status === "provider_failed"
            ? outcome.deliveryOutcome ?? "unknown"
            : outcome.status === "provider_unknown"
              ? "unknown"
            : outcome.status === "db_error"
              ? outcome.deliveryOutcome ??
                (outcome.externalId ? "accepted" : "not_attempted")
              : "not_attempted";
        const failureReason =
          "error" in outcome
            ? outcome.error
            : "reason" in outcome
              ? outcome.reason
              : undefined;
        const runError = await markRunSkipped(
          client,
          claim.id,
          "provider_failed",
          deliveryOutcome,
          failureReason,
        );
        if (runError) {
          return failAfterRunWrite(client, enrollment.id, runError, "Provider-outcome bookkeeping failed");
        }
        const pauseError = await pauseEnrollment(
          client,
          enrollment.id,
          deliveryOutcome === "unknown" || deliveryOutcome === "accepted"
            ? "reconciliation_required"
            : "provider_failed",
          false,
        );
        if (pauseError) {
          return { status: "failed", enrollmentId: enrollment.id, message: pauseError };
        }
        const baseMessage =
          "reason" in outcome
            ? outcome.reason
            : "error" in outcome
              ? outcome.error
              : outcome.status;
        return {
          status: "failed",
          enrollmentId: enrollment.id,
          message: v2ClaimCloseError ? `${baseMessage}; ${v2ClaimCloseError}` : baseMessage,
        };
      }
    }
  }

  if (step.action_type === "send_voicemail_drop") {
    return processVoicemailDropStep(client, enrollment, step, property, claim.id);
  }

  if (step.action_type === "change_status" && step.target_status) {
    const { data: changedProperty, error: changeError } = await client
      .from("properties")
      .update({
        status: step.target_status,
        updated_at: new Date().toISOString(),
      })
      .eq("id", enrollment.property_id)
      .eq("is_dnc_locked", false)
      .select("id")
      .maybeSingle();
    if (changeError) {
      const runError = await markRunSkipped(client, claim.id, "provider_failed");
      if (runError) {
        return failAfterRunWrite(client, enrollment.id, runError, "Status-change bookkeeping failed");
      }
      return {
        status: "failed",
        enrollmentId: enrollment.id,
        message: changeError.message,
      };
    }
    if (!changedProperty) {
      const { data: currentProperty, error: reconcileError } = await client
        .from("properties")
        .select("is_dnc_locked")
        .eq("id", enrollment.property_id)
        .maybeSingle();
      const runError = await markRunSkipped(client, claim.id, "paused");
      if (runError) {
        return failAfterRunWrite(client, enrollment.id, runError, "DNC status-race bookkeeping failed");
      }
      if (reconcileError || !currentProperty?.is_dnc_locked) {
        return {
          status: "failed",
          enrollmentId: enrollment.id,
          message: reconcileError?.message ?? "Property changed before sequence status update.",
        };
      }
      const pauseError = await pauseEnrollment(
        client,
        enrollment.id,
        "dnc",
        true,
      );
      if (pauseError) {
        return {
          status: "failed",
          enrollmentId: enrollment.id,
          message: pauseError,
        };
      }
      return { status: "paused", enrollmentId: enrollment.id, reason: "dnc" };
    }
    const { data: runWrite, error: runError } = await client
      .from("sequence_step_runs")
      .update({ run_at: new Date().toISOString() })
      .eq("id", claim.id)
      .select("id")
      .maybeSingle();
    if (runError || !runWrite) {
      const pauseError = await pauseEnrollment(
        client,
        enrollment.id,
        "reconciliation_required",
        false,
      );
      return {
        status: "failed",
        enrollmentId: enrollment.id,
        message: `Property status changed; run write failed: ${runError?.message ?? "no run row updated"}${pauseError ? `; ${pauseError}` : ""}`,
      };
    }
    const advanceError = await advanceEnrollment(client, enrollment.id, enrollment.sequence_id, step.step_index);
    if (advanceError) {
      const pauseError = await pauseEnrollment(
        client,
        enrollment.id,
        "reconciliation_required",
        false,
      );
      return {
        status: "failed",
        enrollmentId: enrollment.id,
        message: `Property status changed; ${advanceError}${pauseError ? `; ${pauseError}` : ""}`,
      };
    }
    return {
      status: "status_changed",
      enrollmentId: enrollment.id,
      stepIndex: step.step_index,
    };
  }

  // Shouldn't reach here given the check constraint, but stay safe.
  const runError = await markRunSkipped(client, claim.id, "provider_failed");
  if (runError) {
    return failAfterRunWrite(client, enrollment.id, runError, "Unsupported-step bookkeeping failed");
  }
  return {
    status: "failed",
    enrollmentId: enrollment.id,
    message: `Unsupported action_type ${step.action_type}`,
  };
}

/**
 * Helper: advance to the next step OR mark the enrollment completed if
 * this was the last step. Separate so the send_sms and change_status
 * branches share it.
 */
export async function advanceEnrollment(
  client: SupabaseClient<Database>,
  enrollmentId: string,
  sequenceId: string,
  currentStepIndex: number,
): Promise<string | null> {
  const { data: nextStep, error: nextStepError } = await client
    .from("sequence_steps")
    .select("delay_after_previous_minutes")
    .eq("sequence_id", sequenceId)
    .eq("step_index", currentStepIndex + 1)
    .maybeSingle();
  if (nextStepError) return `next step lookup failed: ${nextStepError.message}`;

  if (!nextStep) {
    const { data: completed, error } = await client
      .from("sequence_enrollments")
      .update({
        status: "completed",
        completed_at: new Date().toISOString(),
        next_run_at: null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", enrollmentId)
      .eq("status", "active")
      .eq("current_step_index", currentStepIndex)
      .select("id")
      .maybeSingle();
    return error
      ? `completion write failed: ${error.message}`
      : completed
        ? null
        : "enrollment changed before completion";
  }

  const nextRunAt = delayToDate(
    nextStep.delay_after_previous_minutes,
    new Date(),
  ).toISOString();
  const { data: advanced, error } = await client
    .from("sequence_enrollments")
    .update({
      current_step_index: currentStepIndex + 1,
      next_run_at: nextRunAt,
      updated_at: new Date().toISOString(),
    })
    .eq("id", enrollmentId)
    .eq("status", "active")
    .eq("current_step_index", currentStepIndex)
    .select("id")
    .maybeSingle();
  return error
    ? `advancement write failed: ${error.message}`
    : advanced
      ? null
      : "enrollment changed before advancement";
}

/** Which v2 claim outcome a send result implies; null = provider definitely not reached. */
export function routingV2ProviderClaimOutcome(
  outcome: Awaited<ReturnType<typeof sendSmsToContact>>,
): "sent" | "unknown" | null {
  switch (outcome.status) {
    case "sent":
    case "queued":
      return "sent";
    case "db_error":
      if (outcome.deliveryOutcome === "accepted" || (!outcome.deliveryOutcome && outcome.externalId)) return "sent";
      return outcome.deliveryOutcome === "unknown" ? "unknown" : null;
    case "provider_unknown":
      return "unknown";
    case "provider_failed":
      if (outcome.providerAttempted === false) return null;
      return outcome.deliveryOutcome === "accepted"
        ? "sent"
        : outcome.deliveryOutcome === "unknown" || outcome.deliveryOutcome === undefined
          ? "unknown"
          : null;
    default:
      return null;
  }
}

/**
 * Outcome for a routing v2 refusal. Only takeover / suppression actually paused (or opted out)
 * the enrollment in SQL; flag_off completed it; not_active / missing / cancelled claims changed
 * nothing, so they are reported as skips, never as "paused".
 */
/** A v2 drip whose own road reply is still queued looks again this much later (A-2 F5). */
const REPLY_PENDING_RETRY_MS = 60_000;

function routingV2BlockedOutcome(enrollmentId: string, stepIndex: number, reason: string): TickOutcome {
  if (reason === "person_took_over" || reason === "suppressed") {
    return { status: "paused", enrollmentId, reason: `routing_v2_${reason}` };
  }
  return { status: "skipped_not_eligible", enrollmentId, stepIndex, reason: `routing_v2_${reason}` };
}

export async function markRunSkipped(
  client: SupabaseClient<Database>,
  runId: string,
  reason:
    | "quiet_hours"
    | "consent_revoked"
    | "paused"
    | "escalated"
    | "no_phone"
    | "provider_failed"
    | "not_eligible",
  attemptOutcome: SequenceAttemptOutcome = "not_attempted",
  failureReason?: string,
): Promise<string | null> {
  // Outcome transitions are monotonic. In particular, an accepted/unknown
  // provider intent may never be downgraded to not_attempted by a later
  // bookkeeping path. The retry RPC also requires run_at, so a failed write
  // remains reconciliation-only rather than silently granting a resend.
  const allowedCurrentOutcomes: SequenceAttemptOutcome[] =
    attemptOutcome === "not_attempted"
      ? ["not_attempted"]
      : attemptOutcome === "definitively_rejected"
        ? ["not_attempted", "definitively_rejected", "unknown"]
        : attemptOutcome === "accepted"
          ? ["unknown", "accepted"]
          : ["unknown"];
  const { data, error } = await client
    .from("sequence_step_runs")
    .update({
      run_at: new Date().toISOString(),
      skipped_reason: reason,
      attempt_outcome: attemptOutcome,
      failure_reason: failureReason ?? null,
    })
    .eq("id", runId)
    .eq("claim_active", true)
    .in("attempt_outcome", allowedCurrentOutcomes)
    .select("id")
    .maybeSingle();
  if (error) return `sequence run write failed: ${error.message}`;
  if (!data) return "sequence run outcome changed before bookkeeping";
  return null;
}

export async function failAfterRunWrite(
  client: SupabaseClient<Database>,
  enrollmentId: string,
  runError: string,
  context: string,
): Promise<TickOutcome> {
  const pauseError = await pauseEnrollment(
    client,
    enrollmentId,
    "reconciliation_required",
    false,
  );
  return {
    status: "failed",
    enrollmentId,
    message: `${context}: ${runError}${pauseError ? `; ${pauseError}` : ""}`,
  };
}

export async function pauseEnrollment(
  client: SupabaseClient<Database>,
  enrollmentId: string,
  reason: string,
  permanent: boolean,
): Promise<string | null> {
  let pauseQuery = client
    .from("sequence_enrollments")
    .update({
      status: permanent ? "opted_out" : "paused",
      pause_reason: reason,
      ...(permanent ? { next_run_at: null } : {}),
      updated_at: new Date().toISOString(),
    })
    .eq("id", enrollmentId);
  pauseQuery = permanent
    ? pauseQuery.in("status", ["active", "paused"])
    : pauseQuery.eq("status", "active");
  const { error } = await pauseQuery;
  return error?.message ?? null;
}
