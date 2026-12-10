import { defineConfig } from "vitest/config";
import path from "node:path";

import { loadTestEnv } from "./tests/integration/env";

/**
 * Integration suite — hits the `sandra-crm-test` Supabase project (a real
 * hosted Postgres) so coverage includes RLS, Realtime publications, pg_*
 * extensions, and SECURITY DEFINER functions. Runs only via `npm run
 * test:integration`, not on the pre-commit hook (would be too slow and
 * requires network + creds).
 *
 * Env is loaded from `.env.test.local` via the minimal parser in
 * `tests/integration/env.ts` (shared with the global setup) so we don't
 * pull in `dotenv` just for this.
 */

const env = loadTestEnv();

export default defineConfig({
  test: {
    include: [
      "src/**/*.integration.test.ts",
      // Migration integration tests live alongside the migration SQL files.
      // Added in phase 02-05 to include 046_backfill*.integration.test.ts.
      "supabase/migrations/**/*.integration.test.ts",
    ],
    // This migration replays DDL against an isolated loopback database and
    // rejects hosted URLs. It has its own local-only runner so this hosted
    // suite cannot accidentally select it.
    exclude: [
      "supabase/migrations/20261112120100_multi_number_sender_rpcs.integration.test.ts",
      "supabase/migrations/20261021210000_campaign_queue_batched_controls.integration.test.ts",
      "e2e/stress/my-leads-queue/smoke.integration.test.ts",
      "e2e/stress/my-leads-queue/race.dispatch.integration.test.ts",
      "supabase/migrations/20261009060100_dialpad_outcome_reconciliation.integration.test.ts",
      "supabase/migrations/20261009060000_dialpad_projection_preserve_queue_until_outcome.integration.test.ts",
      "supabase/migrations/20261008135000_norma_inbound_call_records.integration.test.ts",
      // Destructive + local-only (assertLocalOnlyEnvironment); runs via
      // vitest.filter-local.config.ts against a disposable local stack.
      "src/lib/prospects/filter-to-supabase.integration.test.ts",
      "src/lib/prospects/filter-cache-triggers.integration.test.ts",
      "supabase/migrations/20260929238000_sequence_replace_steps.integration.test.ts",
      "supabase/migrations/20261021200000_voicemail_drop_step.integration.test.ts",
      "supabase/migrations/20261021200100_reserve_voicemail_drop_with_cap.integration.test.ts",
      "supabase/migrations/20261021200200_voicemail_drop_record_outcome.integration.test.ts",
      "supabase/migrations/20261021200400_voicemail_drop_rotation.integration.test.ts",
      "supabase/migrations/20261021230000_voicemail_drop_proof_copy.integration.test.ts",
      "src/lib/voicemail-drop/status-reconcile.integration.test.ts",
      "src/lib/voicemail-drop/reconcile-matrix.integration.test.ts",
      "src/lib/voicemail-drop/service-role-grants.integration.test.ts",
      "src/lib/voicemail-drop/inbound-call.integration.test.ts",
      "supabase/migrations/20260930038000_sequence_canary_controls.integration.test.ts",
      "supabase/migrations/20261001200000_direct_calls.integration.test.ts",
      "supabase/migrations/20261002020000_direct_browser_watchdog.integration.test.ts",
      "supabase/migrations/20261002005023_direct_recording_integration.integration.test.ts",
      "supabase/migrations/20261002015000_direct_recording_library.integration.test.ts",
      "supabase/migrations/20261002016200_direct_training_wrapup.integration.test.ts",
      "supabase/migrations/20261002120000_norma_call_requests.integration.test.ts",
      "supabase/migrations/20261008135100_norma_outbound_recording_state.integration.test.ts",
      "supabase/migrations/norma_call_queue_grants.integration.test.ts",
      "supabase/migrations/20261002120100_norma_m2_hardening.integration.test.ts",
      "supabase/migrations/20261002120200_norma_m2_review_fixes.integration.test.ts",
      "supabase/migrations/20261004090000_norma_call_twice.integration.test.ts",
      "supabase/migrations/20261008090100_norma_retry_next_step_union_reviewed.integration.test.ts",
      "supabase/migrations/20261008090100_norma_retry_admission.integration.test.ts",
      "supabase/migrations/20261008090100_norma_mark_reviewed.integration.test.ts",
      "supabase/migrations/20260927023443_dialpad_cti_kpi_seller_speech.integration.test.ts",
      "supabase/migrations/20260929034021_dialpad_cti_foundation.integration.test.ts",
      "supabase/migrations/20260929120000_dialpad_cti_call_projection.integration.test.ts",
      "supabase/migrations/20260929180000_dialpad_cti_dispatch.integration.test.ts",
      "supabase/migrations/20260929210000_dialpad_recording_foundation.integration.test.ts",
      "supabase/migrations/20260930030000_dialpad_recording_timing.integration.test.ts",
      "supabase/migrations/20260930031000_dialpad_recording_provider_window_finalizer.integration.test.ts",
      "supabase/migrations/20260929200000_dialpad_cti_custom_data.integration.test.ts",
      "supabase/migrations/20260929236500_my_leads_drip_scope.integration.test.ts",
      "supabase/migrations/20261003120000_my_leads_queue_row_lookup.integration.test.ts",
      "supabase/migrations/20261003130000_my_leads_conflicts_non_retryable.integration.test.ts",
      "supabase/migrations/20261005100000_my_leads_housekeeping_tools.integration.test.ts",
      "supabase/migrations/20261008090000_finalize_single_shot_per_attempt.integration.test.ts",
      "supabase/migrations/20261005100100_my_leads_housekeeping_reassign.integration.test.ts",
      "supabase/migrations/20261005110000_acquisition_attempt_outcome_voicemail_not_logged.integration.test.ts",
      "supabase/migrations/20261005120000_next_step_schema.integration.test.ts",
      "supabase/migrations/20261005120500_fn_create_next_step.integration.test.ts",
      "supabase/migrations/20261005121000_next_step_read_model.integration.test.ts",
      "supabase/migrations/20261005121200_next_step_mode_aware_lifecycle.integration.test.ts",
      "supabase/migrations/20261005121500_next_step_relabel_functions.integration.test.ts",
      "supabase/migrations/20261005130000_offer_follow_up_chain.integration.test.ts",
      "supabase/migrations/20261005130100_set_lead_next_action_next_step.integration.test.ts",
      "supabase/migrations/20261005130200_jitter_softphone_callback_next_step.integration.test.ts",
      "supabase/migrations/20261005130300_jitter_writeback_callback_next_step.integration.test.ts",
      "supabase/migrations/20261005130400_norma_complete_call_next_step.integration.test.ts",
      "supabase/migrations/20261005130500_norma_needs_review_next_step.integration.test.ts",
      "supabase/migrations/20261005122000_my_leads_housekeeping_reassign_sources.integration.test.ts",
      "supabase/migrations/20261005140000_my_leads_housekeeping_reassign_queue_scope.integration.test.ts",
      "supabase/migrations/20261005150000_my_leads_call_next.integration.test.ts",
      "supabase/migrations/20261015010000_my_leads_work_queue_classifier.integration.test.ts",
      "supabase/migrations/20261015020100_my_leads_pin_no_expiry.integration.test.ts",
      "supabase/migrations/20261015020300_rep_sms_delivery_target_read.integration.test.ts",
      "supabase/migrations/20261015020200_my_leads_work_facts_zip_signed_touch.integration.test.ts",
      "supabase/migrations/20261015030000_my_leads_work_classified_perf.integration.test.ts",
      "supabase/migrations/20261015040000_my_leads_approved_snooze_multi_house.integration.test.ts",
      "supabase/migrations/20261020130000_my_leads_work_new_lead_in_drip.integration.test.ts",
      "supabase/migrations/20261021090000_my_leads_work_classified_cached.integration.test.ts",
      "supabase/migrations/20261021120000_stale_decision_context_non_retryable_sqlstate.integration.test.ts",
      "supabase/migrations/20261021130000_deterministic_conflicts_non_retryable_sqlstate.integration.test.ts",
      "supabase/migrations/20261016040000_homeowner_houses_first_page.integration.test.ts",
      "supabase/migrations/20261005160000_post_call_prompt_support.integration.test.ts",
      "supabase/migrations/20261005170000_seller_appointment_reminders.integration.test.ts",
      "supabase/migrations/20261005180000_dialpad_hangup_link_capture.integration.test.ts",
      "supabase/migrations/20261006100000_dialpad_ledger_keys_native_columns.integration.test.ts",
      "supabase/migrations/20261006100100_dialpad_intent_timeout.integration.test.ts",
      "supabase/migrations/20261006100200_contact_phone_numbers.integration.test.ts",
      "supabase/migrations/20261007200000_contact_phone_numbers_batched_backfill.integration.test.ts",
      "supabase/migrations/20261006100300_dialpad_native_matching.integration.test.ts",
      "supabase/migrations/20261006100300_dialpad_native_concurrency.integration.test.ts",
      "supabase/migrations/20261006100400_dialpad_native_assign_to_lead.integration.test.ts",
      "supabase/migrations/20261006100500_dialpad_artifact_fetches.integration.test.ts",
      "supabase/migrations/20261007100000_lead_comps_foundation.integration.test.ts",
      "supabase/migrations/20261007150000_call_prompt_acknowledgement.integration.test.ts",
      "supabase/migrations/20261007150100_dialpad_api_dial_support.integration.test.ts",
      "supabase/migrations/20261007150200_dialpad_unmatched_event_redaction.integration.test.ts",
      "supabase/migrations/20261007150300_my_leads_callbacks_due.integration.test.ts",
      "supabase/migrations/20261007160000_acquisition_contract_defaults.integration.test.ts",
      "supabase/migrations/20261007170000_acquisition_offer_projections.integration.test.ts",
      "supabase/migrations/20261007190000_call_facts.integration.test.ts",
      "supabase/migrations/20261008110000_dialpad_cti_custom_data_oauthapp.integration.test.ts",
      "supabase/migrations/20261008130000_dialpad_call_audio.integration.test.ts",
      "src/lib/my-leads/seller-reminder.transport.integration.test.ts",
      "src/lib/ai-responder/template-claims.integration.test.ts",
      "supabase/migrations/20261008143000_pipeline_runs.integration.test.ts",
      "supabase/migrations/20261008143100_pipeline_runs_access_policy.integration.test.ts",
      "supabase/migrations/20261008143200_messages_v2_hardening.integration.test.ts",
      "supabase/migrations/20261008143300_messages_v2_send_reservation.integration.test.ts",
      "supabase/migrations/20261008143400_messages_v2_dead_letter.integration.test.ts",
      "supabase/migrations/20261008143500_dead_letter_resolution.integration.test.ts",
      "supabase/migrations/20261008143500_dead_letter_resolution.sweeper.integration.test.ts",
      "supabase/migrations/20261008143600_consent_unavailable_pause.integration.test.ts",
      "supabase/migrations/20261008143700_jev_thresholds_q5.integration.test.ts",
      "supabase/migrations/20261008143800_jev_thresholds_rls_parity.integration.test.ts",
      "supabase/migrations/20261008144100_suppression_recovery_db_truth.integration.test.ts",
      "supabase/migrations/20261008144200_suppression_ledger_rule.integration.test.ts",
      "supabase/migrations/20261008150000_hold_alert_deliveries.integration.test.ts",
      "supabase/migrations/20261008150100_messages_v2_hold_actions.integration.test.ts",
      "supabase/migrations/20261008220000_ai_responder_reply_generation.integration.test.ts",
      "supabase/migrations/20261008150200_hold_resolve_stale_guard_and_alert_sending.integration.test.ts",
      "supabase/migrations/20261008210000_hold_alerts_new_only.integration.test.ts",
      "supabase/migrations/20261008230000_messages_v2_holds_new_backlog.integration.test.ts",
      "supabase/migrations/20261008300100_jev_action_undo.integration.test.ts",
      "supabase/migrations/20261030210000_routing_v2_model_stop_suppression.integration.test.ts",
      "supabase/migrations/20261008300200_wrong_number_all_confirm_suppresses.integration.test.ts",
      "supabase/migrations/20261008300200_wrong_number_all_rollback_race.integration.test.ts",
      "supabase/migrations/20261030250000_routing_v2_wrong_number_all.integration.test.ts",
      "supabase/migrations/20261008300000_jev_opted_out_human_only.integration.test.ts",
      "src/app/(dashboard)/messages-v2/hold-actions.rpc.integration.test.ts",
      "src/lib/hold-alerts/store.integration.test.ts",
      "supabase/migrations/20261008212000_messages_v2_confirm_records_pending_suppression.integration.test.ts",
      "supabase/migrations/20261008211000_messages_v2_scorecard.integration.test.ts",
      "supabase/migrations/20261008180000_replay_harness.integration.test.ts",
      "supabase/migrations/20261008250000_luna_suggestions.integration.test.ts",
      "scripts/messages-v2/replay/replay.integration.test.ts",
      "supabase/migrations/20261008310000_auto_reply_templates.integration.test.ts",
      "supabase/migrations/20261009040000_auto_reply_templates_wrong_number_hostile.integration.test.ts",
      "supabase/migrations/20261012020000_auto_reply_templates_number_source.integration.test.ts",
      "supabase/migrations/20261030131000_auto_reply_templates_routing_v2_keys.integration.test.ts",
      "supabase/migrations/20261030180000_routing_v2_dealmachine_value_cache.integration.test.ts",
      "supabase/migrations/20261111120000_dealmachine_value_cache_land_signal.integration.test.ts",
      "supabase/migrations/20261012010000_nurture_auto_drip.integration.test.ts",
      "supabase/migrations/20261030181000_routing_v2_versioned_drips.integration.test.ts",
      "supabase/migrations/20261030230000_routing_v2_outbox_delivery_recheck.integration.test.ts",
      "supabase/migrations/20261031130000_routing_v2_live_decision_log.integration.test.ts",
      "supabase/migrations/20261031130100_routing_v2_legacy_drip_snapshots.integration.test.ts",
      "supabase/migrations/20261031130200_routing_v2_skip_first_step.integration.test.ts",
      "supabase/migrations/20261031130300_routing_v2_live_transition_guard.integration.test.ts",
      "supabase/migrations/20261031130400_routing_v2_outbox_provider_fence.integration.test.ts",
      "supabase/migrations/20261031130500_routing_v2_live_transition_alerts_survive.integration.test.ts",
      "supabase/migrations/20261031130600_routing_v2_live_hold_alerts.integration.test.ts",
      "supabase/migrations/20261031130700_routing_v2_outbox_delivery.integration.test.ts",
      "supabase/migrations/20261031130800_routing_v2_phone_action_live_evidence.integration.test.ts",
      "supabase/migrations/20261031130900_routing_v2_one_canary_check.integration.test.ts",
      "supabase/migrations/20261031131000_routing_v2_outbox_never_silent.integration.test.ts",
      "supabase/migrations/20261031131100_routing_v2_test_run_send_isolation.integration.test.ts",
      "supabase/migrations/20261031131200_routing_v2_model_spend_ledger.integration.test.ts",
      "supabase/migrations/20261031131300_routing_v2_flag_off_human_queue.integration.test.ts",
      "supabase/migrations/20261031131400_routing_v2_inbound_audit.integration.test.ts",
      "supabase/migrations/20261031131500_routing_v2_held_lead_drip_check.integration.test.ts",
      "supabase/migrations/20261031131600_routing_v2_hold_scope.integration.test.ts",
      "supabase/migrations/20261031131700_routing_v2_hold_upgrade_takeover_scope.integration.test.ts",
      "supabase/migrations/20261031131800_routing_v2_phone_action_safety_hold.integration.test.ts",
      "supabase/migrations/20261031131900_routing_v2_fence_held_lead.integration.test.ts",
      "supabase/migrations/20261031132000_routing_v2_effects_durable.integration.test.ts",
      "supabase/migrations/20261031132100_routing_v2_gate_bounded.integration.test.ts",
      "supabase/migrations/20261031132200_routing_v2_safety_decision_atomic.integration.test.ts",
      "supabase/migrations/20261031140100_routing_v2_safety_obligations.integration.test.ts",
      "supabase/migrations/20261031140200_routing_v2_obligations_person_and_fallback.integration.test.ts",
      "supabase/migrations/20261031140000_routing_v2_model_stop_release_hold.integration.test.ts",
      "supabase/migrations/20261031140300_routing_v2_model_stop_release_obligations.integration.test.ts",
      "supabase/migrations/20261104120000_switchboard_read_norma_lead_details.integration.test.ts",
      "supabase/migrations/20261119120000_switchboard_read_norma_interested_since.integration.test.ts",
      "supabase/migrations/20261122120000_switchboard_read_norma_lead_thread.integration.test.ts",
      "supabase/migrations/20261209120000_contact_main_phone.integration.test.ts",
      "src/lib/ai-responder/nurture-auto-drip.db.integration.test.ts",
      "src/lib/ai-responder/nine-questions.dispatch.integration.test.ts",
      "src/lib/ai-responder/routing-v2.dispatch.integration.test.ts",
      "src/lib/ai-responder/routing-v2.ok-after-no.dispatch.integration.test.ts",
      "src/lib/routing-v2-backfill/backfill.db.integration.test.ts",
      "src/lib/hot-sellers/hot-handoff.db.integration.test.ts",
      "src/lib/hot-sellers/hot-dispatch-switch-on.db.integration.test.ts",
      "src/lib/hot-sellers/hot-acceptance-matrix.db.integration.test.ts",
      "src/lib/hot-sellers/delayed-path-responder-off.db.integration.test.ts",
      "src/lib/hold-alerts/claim-with-cap.db.integration.test.ts",
      "src/lib/hold-alerts/lead-replies-since.db.integration.test.ts",
      "supabase/migrations/20260929237000_sequence_detail.integration.test.ts",
      "supabase/migrations/20260929239000_drips_followups.integration.test.ts",
      "supabase/migrations/20260929239000_drips_snapshot_isolation.integration.test.ts",
      "supabase/migrations/20260930035000_drip_reply_failed_send_keeps_flag.integration.test.ts",
      "supabase/migrations/20260930001000_recording_endpoint_configuration.integration.test.ts",
      "supabase/migrations/20260930030000_dialpad_recording_timing.integration.test.ts",
      "supabase/migrations/20261002110100_search_properties.integration.test.ts",
      "tests/search-oracle/oracle-comparison.integration.test.ts",
      "src/lib/prospects/search-filter-composition.integration.test.ts",
      "src/lib/prospects/search-eval-budget.integration.test.ts",
      // Local-only: designation setup + failure injection need loopback Postgres.
      "src/lib/leads/outreach-dispo.db.integration.test.ts",
      "supabase/migrations/20261014130000_rep_sms_inbound_stamp.integration.test.ts",
      // Slack rehearsal and fixtures must never run against the hosted project.
      "src/lib/integrations/slack/unfurl-data.db.integration.test.ts",
      "supabase/migrations/20261003130001_slack_lead_unfurl_foundation.integration.test.ts",
      "supabase/migrations/20261007210000_slack_canary_safety.integration.test.ts",
      "supabase/migrations/20261007210100_slack_canary_execution_fence.integration.test.ts",
    ],
    environment: "node",
    reporters: ["default"],
    // Cross-process mutex: a Postgres advisory lock so only one
    // integration run truncates the shared test DB at a time — covers
    // other worktrees, agents, and machines, which a lockfile can't.
    globalSetup: ["./tests/integration/global-setup.ts"],
    // Real DB calls — 30s per test covers a reset + a few inserts + a
    // query with comfortable headroom.
    testTimeout: 30000,
    hookTimeout: 120000,
    // Sequential by default — tests TRUNCATE shared tables in beforeEach,
    // so parallel execution would race.
    fileParallelism: false,
    env: {
      TEST_SUPABASE_URL:
        process.env.TEST_SUPABASE_URL ?? env.TEST_SUPABASE_URL ?? "",
      TEST_SUPABASE_ANON_KEY:
        process.env.TEST_SUPABASE_ANON_KEY ?? env.TEST_SUPABASE_ANON_KEY ?? "",
      TEST_SUPABASE_SERVICE_ROLE_KEY:
        process.env.TEST_SUPABASE_SERVICE_ROLE_KEY ??
        env.TEST_SUPABASE_SERVICE_ROLE_KEY ??
        "",
      // Same session-pooler URL global-setup.ts already uses for the
      // suite's advisory lock — passed through here too so a test file's
      // own beforeAll (a worker process, unlike globalSetup which runs in
      // the main process and reads it directly via loadTestEnv()) can
      // also connect directly, e.g. to replay a migration under the same
      // lock rather than trusting the shared project's existing schema.
      TEST_SUPABASE_DB_URL:
        process.env.TEST_SUPABASE_DB_URL ?? env.TEST_SUPABASE_DB_URL ?? "",
      // Force the mock address verifier so integration tests never call
      // SmartyStreets for real. Real CASS coverage lives in the
      // `smartystreets.test.ts` unit suite.
      ADDRESS_VERIFIER_PROVIDER: "mock",
      // Same story for SMS — mock provider so no real Dialpad calls.
      MESSAGING_PROVIDER: "mock",
      // Skip-trace also defaults to mock. Tracerfy real-API coverage
      // lives in the unit suite (src/lib/skip-trace/providers/tracerfy.test.ts).
      SKIP_TRACE_PROVIDER: "mock",
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      "@tests": path.resolve(__dirname, "./tests"),
      "server-only": path.resolve(
        __dirname,
        "./node_modules/server-only/empty.js",
      ),
    },
  },
});
