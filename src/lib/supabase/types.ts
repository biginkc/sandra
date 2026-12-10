export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      norma_inbound_calls: {
        Row: { id: string; org_id: string; provider_call_id: string; from_e164: string; to_e164: string; completed: boolean; reconciliation_state: "pending" | "done" | "denied" | "unavailable"; reconciliation_attempts: number; next_lookup_at: string; recording_state: "pending" | "reported_available" | "not_recorded"; review_state: "needs_review" | "associated"; property_id: string | null; reviewed_by: string | null; reviewed_at: string | null; created_at: string; updated_at: string }
        Insert: never
        Update: { reconciliation_state?: "pending" | "done" | "denied" | "unavailable" }
        Relationships: []
      }

      direct_call_operators: {
        Row: { user_id: string; org_id: string; telnyx_credential_id: string; sip_username: string; created_at: string }
        Insert: { user_id: string; org_id: string; telnyx_credential_id: string; sip_username: string; created_at?: string }
        Update: { telnyx_credential_id?: string; sip_username?: string }
        Relationships: []
      }
      direct_calls: {
        Row: { id: string; org_id: string; operator_user_id: string; property_id: string | null; preparation_property_id: string | null; contact_id: string | null; destination_e164: string; caller_id_e164: string; time_limit_secs: number; browser_dial_started_at: string | null; status: string; browser_leg_id: string | null; seller_leg_id: string | null; browser_command_id: string; seller_dial_state: string | null; hangup_cause: string | null; failure_reason: string | null; client_request_id: string; created_at: string; connected_at: string | null; ended_at: string | null; updated_at: string; resume_pending: boolean; resume_claimed_at: string | null }
        Insert: { id?: string; org_id: string; operator_user_id: string; property_id?: string | null; preparation_property_id?: string | null; contact_id?: string | null; destination_e164: string; caller_id_e164: string; time_limit_secs?: number; browser_dial_started_at?: string | null; status?: string; browser_leg_id?: string | null; seller_leg_id?: string | null; browser_command_id?: string; seller_dial_state?: string | null; hangup_cause?: string | null; failure_reason?: string | null; client_request_id: string; created_at?: string; connected_at?: string | null; ended_at?: string | null; updated_at?: string; resume_pending?: boolean; resume_claimed_at?: string | null }
        Update: { time_limit_secs?: number; browser_dial_started_at?: string | null; status?: string; browser_leg_id?: string | null; seller_leg_id?: string | null; seller_dial_state?: string | null; hangup_cause?: string | null; failure_reason?: string | null; connected_at?: string | null; ended_at?: string | null; updated_at?: string }
        Relationships: []
      }
      direct_call_cleanups: {
        Row: { id: string; org_id: string; operator_user_id: string; direct_call_id: string; kind: string; leg_id: string | null; attempts: number; acked_at: string | null; next_attempt_at: string; confirmed_at: string | null; dial_role: string | null; dial_started_at: string | null; resolve_after: string | null; backstop_at: string | null; empty_matches: number; last_error: string | null; created_at: string }
        Insert: { id?: string; org_id: string; operator_user_id: string; direct_call_id: string; kind: string; leg_id?: string | null; attempts?: number; acked_at?: string | null; next_attempt_at?: string; confirmed_at?: string | null; dial_role?: string | null; dial_started_at?: string | null; resolve_after?: string | null; backstop_at?: string | null; empty_matches?: number; last_error?: string | null; created_at?: string }
        Update: { attempts?: number; acked_at?: string | null; next_attempt_at?: string; confirmed_at?: string | null; empty_matches?: number; last_error?: string | null }
        Relationships: []
      }
      direct_call_events: {
        Row: { provider_event_id: string; direct_call_id: string | null; event_type: string; occurred_at: string | null; received_at: string; processed_at: string | null; payload: Json }
        Insert: { provider_event_id: string; direct_call_id?: string | null; event_type: string; occurred_at?: string | null; received_at?: string; processed_at?: string | null; payload: Json }
        Update: { direct_call_id?: string | null; processed_at?: string | null }
        Relationships: []
      }
      sequence_canary_controls: {
        Row: { key: string; value: string; changed_by: string; changed_at: string }
        Insert: { key: string; value: string; changed_by: string; changed_at?: string }
        Update: { value?: string; changed_by?: string; changed_at?: string }
        Relationships: []
      }
      dialpad_org_connections: {
        Row: { id: string; org_id: string; status: string; cti_client_id: string; allowed_origins: string[]; webhook_secret_ref: string; webhook_secret_version: number; dialpad_company_id: string | null; directory_api_key_ref: string | null; recording_ingest_endpoint: string | null; dial_endpoint: string; dial_api_key_ref: string | null; created_at: string; updated_at: string }
        Insert: { id?: string; org_id: string; status?: string; cti_client_id: string; allowed_origins?: string[]; webhook_secret_ref: string; webhook_secret_version?: number; dialpad_company_id?: string | null; directory_api_key_ref?: string | null; recording_ingest_endpoint?: string | null; dial_endpoint?: string; dial_api_key_ref?: string | null; created_at?: string; updated_at?: string }
        Update: { status?: string; cti_client_id?: string; allowed_origins?: string[]; webhook_secret_ref?: string; webhook_secret_version?: number; dialpad_company_id?: string | null; directory_api_key_ref?: string | null; recording_ingest_endpoint?: string | null; dial_endpoint?: string; dial_api_key_ref?: string | null; updated_at?: string }
        Relationships: []
      }

      dialpad_member_bindings: {
        Row: { id: string; org_id: string; user_id: string; dialpad_user_id: string; status: string; claimed_at: string; verified_at: string | null; verification_kind: string | null; verification_ref: string | null; revoked_at: string | null; revoked_reason: string | null; created_at: string; updated_at: string }
        Insert: { id?: string; org_id: string; user_id: string; dialpad_user_id: string; status?: string; claimed_at?: string; created_at?: string; updated_at?: string }
        Update: { status?: string; verified_at?: string | null; verification_kind?: string | null; verification_ref?: string | null; revoked_at?: string | null; revoked_reason?: string | null; updated_at?: string }
        Relationships: []
      }

      dialpad_number_grants: {
        Row: { id: string; org_id: string; user_id: string; caller_number_e164: string; identity_type: string | null; identity_id: string | null; status: string; granted_by: string; granted_at: string; revoked_at: string | null; revoked_by: string | null }
        Insert: { id?: string; org_id: string; user_id: string; caller_number_e164: string; identity_type?: string | null; identity_id?: string | null; granted_by: string; granted_at?: string }
        Update: { status?: string; revoked_at?: string | null; revoked_by?: string | null }
        Relationships: []
      }

      dialpad_call_intents: {
        Row: { id: string; org_id: string; connection_id: string; rep_user_id: string; binding_id: string; dialpad_user_id: string; property_id: string; contact_id: string; phone_slot: number; destination_e164: string; assignment_episode_id: string; number_grant_id: string | null; caller_number_e164: string | null; caller_identity_type: string | null; caller_identity_id: string | null; custom_data: string; idempotency_key: string; request_hash: string; status: string; prepared_at: string; expires_at: string; matched_provider_call_id: string | null; matched_event_id: string | null; matched_at: string | null; cancelled_at: string | null; dispatch_authorized_at: string | null }
        Insert: { id?: string; org_id: string; connection_id: string; rep_user_id: string; binding_id: string; dialpad_user_id: string; property_id: string; contact_id: string; phone_slot: number; destination_e164: string; assignment_episode_id: string; number_grant_id?: string | null; caller_number_e164?: string | null; caller_identity_type?: string | null; caller_identity_id?: string | null; custom_data: string; idempotency_key: string; request_hash: string; prepared_at?: string; expires_at: string }
        Update: { status?: string; matched_provider_call_id?: string | null; matched_event_id?: string | null; matched_at?: string | null; cancelled_at?: string | null; dispatch_authorized_at?: string | null }
        Relationships: []
      }

      dialpad_call_events: {
        Row: { id: string; org_id: string; connection_id: string; provider_call_id: string; event_state: string; event_timestamp_ms: number; payload: Json; payload_sha256: string; signature_alg: string; secret_version: number; received_at: string; disposition: string; disposition_reason: string | null; matched_intent_id: string | null; conflicts_with_event_id: string | null; disposed_at: string | null; projected_at: string | null; process_attempts: number; last_process_error: string | null; redacted_at: string | null }
        Insert: { id?: string; org_id: string; connection_id: string; provider_call_id: string; event_state: string; event_timestamp_ms: number; payload: Json; payload_sha256: string; signature_alg?: string; secret_version: number; received_at?: string; disposition?: string; disposition_reason?: string | null; conflicts_with_event_id?: string | null; disposed_at?: string | null }
        Update: { disposition?: string; disposition_reason?: string | null; matched_intent_id?: string | null; disposed_at?: string | null; projected_at?: string | null; process_attempts?: number; last_process_error?: string | null }
        Relationships: []
      }

      dialpad_recording_captures: {
        Row: { id: string; org_id: string; intent_id: string; rep_user_id: string; call_activity_id: string; provider_call_id: string; status: string; opened_at: string; closed_at: string | null; close_reason: string | null; claim_token: string | null; claimed_by: string | null; claimed_at: string | null; lease_expires_at: string | null; drain_deadline_at: string | null; seal_attempts: number; result_at: string | null; failure_code: string | null; result_identity: Json | null; created_at: string; updated_at: string }
        Insert: Record<string, never>
        Update: Record<string, never>
        Relationships: []
      }

      dialpad_recording_segments: {
        Row: { capture_id: string; org_id: string; track: string; epoch: number; chunk_count: number; total_bytes: number; max_seq: number | null; eof_seq: number | null; eof_sha256: string | null; eof_marked_at: string | null; created_at: string; updated_at: string }
        Insert: Record<string, never>
        Update: Record<string, never>
        Relationships: []
      }

      dialpad_recording_chunks: {
        Row: { capture_id: string; org_id: string; track: string; epoch: number; seq: number; size_bytes: number; sha256: string; is_eof: boolean; storage_path: string; recorded_at: string }
        Insert: Record<string, never>
        Update: Record<string, never>
        Relationships: []
      }

      dialpad_recording_track_finals: {
        Row: { capture_id: string; org_id: string; track: string; epoch: number; completeness: string; decode_ok: boolean; eof_verified: boolean; contiguous: boolean; source_chunk_count: number; source_bytes: number; source_last_seq: number; storage_path: string | null; size_bytes: number | null; sha256: string | null; codec: string | null; sample_rate_hz: number | null; channels: number | null; decoded_duration_ms: number | null; partial_reason: string | null; registered_by: string; registered_at: string }
        Insert: Record<string, never>
        Update: Record<string, never>
        Relationships: []
      }

      dialpad_recording_ingest_grants: {
        Row: { id: string; org_id: string; capture_id: string; rep_user_id: string; epoch: number; token_hash: string; created_at: string; expires_at: string; revoked_at: string | null; consumed_at: string | null; consumed_by: string | null }
        Insert: Record<string, never>
        Update: Record<string, never>
        Relationships: []
      }

      dialpad_recording_vad_batches: {
        Row: { batch_id: string; capture_id: string; org_id: string; track: string; epoch: number; range_count: number; ranges_sha256: string; recorded_at: string }
        Insert: Record<string, never>
        Update: Record<string, never>
        Relationships: []
      }

      dialpad_recording_vad_ranges: {
        Row: { capture_id: string; org_id: string; track: string; epoch: number; batch_id: string; range_index: number; start_sample: number; end_sample: number; evidence_ref: string; recorded_at: string }
        Insert: Record<string, never>
        Update: Record<string, never>
        Relationships: []
      }

      dialpad_recording_vad_totals: {
        Row: { capture_id: string; org_id: string; voiced_samples: number; high_water_epoch: number | null; high_water_end_sample: number | null; measurement_status: string; provider_window_evidence: Json | null; finalized_at: string | null; updated_at: string }
        Insert: Record<string, never>
        Update: Record<string, never>
        Relationships: []
      }

      dialpad_recording_vad_threshold_latches: {
        Row: { capture_id: string; org_id: string; threshold_samples: number; crossing_total_samples: number; crossing_epoch: number; crossing_sample: number; crossing_start_sample: number; crossing_end_sample: number; evidence_ref: string; latched_at: string }
        Insert: Record<string, never>
        Update: Record<string, never>
        Relationships: []
      }

      dialpad_recording_pcm_batches: {
        Row: { batch_id: string; capture_id: string; org_id: string; track: string; epoch: number; processed_through_sample: number; pcm_eof_sample: number | null; source_sample_rate_hz: number | null; source_channels: number | null; source_codec: string | null; degraded_reasons: Json; batch_sha256: string; recorded_at: string }
        Insert: Record<string, never>
        Update: Record<string, never>
        Relationships: []
      }

      dialpad_recording_pcm_progress: {
        Row: { capture_id: string; org_id: string; track: string; epoch: number; processed_through_sample: number; pcm_eof_sample: number | null; source_sample_rate_hz: number | null; source_channels: number | null; source_codec: string | null; degraded_reasons: Json; updated_at: string }
        Insert: Record<string, never>
        Update: Record<string, never>
        Relationships: []
      }

      dialpad_recording_timing_batches: {
        Row: { capture_id: string; org_id: string; epoch: number; batch_id: string; content_hash: string; record_count: number; payload_bytes: number; created_at: string }
        Insert: Record<string, never>
        Update: Record<string, never>
        Relationships: []
      }

      dialpad_recording_timing_records: {
        Row: { capture_id: string; org_id: string; epoch: number; stream: string; seq: number; content_hash: string; record: Json; payload_bytes: number; created_at: string }
        Insert: Record<string, never>
        Update: Record<string, never>
        Relationships: []
      }

      dialpad_recording_timing_state: {
        Row: { capture_id: string; org_id: string; epoch: number; status: string; persisted_sequences: Json | null; last_sequences: Json | null; reasons: Json; final_request_hash: string | null; finalized_at: string | null }
        Insert: Record<string, never>
        Update: Record<string, never>
        Relationships: []
      }

      dialpad_recording_provider_window_policies: {
        Row: { org_id: string; policy_version: string; algorithm_version: string; policy_hash: string; mapping_method: string; time_unit: string; sample_rate_hz: number; domain_start_sample: number; domain_end_sample: number; lower_slope_us_per_sample: number; lower_intercept_us: number; upper_slope_us_per_sample: number; upper_intercept_us: number; classification_overcount_samples: number; supported_duration_max_seconds: number; supported_anchor_cadence_ms: number; supported_stall_max_ms: number; supported_drift_ppm: number; supported_capture_margin_us: number; supported_provider_start_margin_us: number; supported_provider_end_margin_us: number; evidence_digest: string; evidence_refs: Json; acceptance_note: string; accepted_at: string | null; accepted_by: string | null; revoked_at: string | null; created_at: string }
        Insert: Record<string, never>
        Update: Record<string, never>
        Relationships: []
      }

      dialpad_recording_provider_window_results: {
        Row: { capture_id: string; org_id: string; call_activity_id: string; intent_id: string; epoch: number; provider_call_id: string; policy_version: string; policy_hash: string; algorithm_version: string; input_digest: string; observed_samples: number; eligible_samples: number | null; status: string; reasons: Json; sample_window: Json; selected_summary: Json; evaluated_at: string }
        Insert: Record<string, never>
        Update: Record<string, never>
        Relationships: []
      }

      dialpad_recording_shadow_measurements: {
        Row: { capture_id: string; org_id: string; call_activity_id: string; intent_id: string; algorithm_version: string; input_digest: string; evidence_manifest: Json; observed_samples: number; observed_samples_by_epoch: Json; eligible_samples: null; timing_status: string; evidence_status: string; reasons: Json; evaluated_at: string }
        Insert: Record<string, never>
        Update: Record<string, never>
        Relationships: []
      }

      dialpad_recording_shadow_event_changes: {
        Row: { change_id: number; event_id: string; org_id: string; change_kind: string; recorded_at: string }
        Insert: Record<string, never>
        Update: Record<string, never>
        Relationships: []
      }

      rep_sms_sender_assignments: {
        Row: { id: string; org_id: string; user_id: string; provider: string; provider_account_id: string | null; provider_sender_id: string | null; phone_e164: string; label: string; is_default: boolean; active: boolean; updated_by: string; updated_at: string; composition_policy_version: number; grant_status: string; granted_at: string; revoked_at: string | null; revoked_by: string | null }
        Insert: { id?: string; org_id: string; user_id: string; provider?: string; provider_account_id?: string | null; provider_sender_id?: string | null; phone_e164: string; label: string; is_default?: boolean; active?: boolean; updated_by: string; updated_at?: string; composition_policy_version?: number; grant_status?: string; granted_at?: string; revoked_at?: string | null; revoked_by?: string | null }
        Update: { active?: boolean; is_default?: boolean; label?: string; provider?: string; provider_account_id?: string | null; provider_sender_id?: string | null; composition_policy_version?: number; grant_status?: string; granted_at?: string; revoked_at?: string | null; revoked_by?: string | null; updated_by?: string; updated_at?: string }
        Relationships: []
      }

      rep_sms_rollout_enrollments: {
        Row: { org_id: string; user_id: string; enabled: boolean; enrolled_at: string | null; enrolled_by: string | null; updated_at: string; updated_by: string | null }
        Insert: { org_id: string; user_id: string; enabled?: boolean; enrolled_at?: string | null; enrolled_by?: string | null; updated_at?: string; updated_by?: string | null }
        Update: { enabled?: boolean; enrolled_at?: string | null; enrolled_by?: string | null; updated_at?: string; updated_by?: string | null }
        Relationships: []
      }

      rep_sms_obligations: {
        Row: { id: string; org_id: string; property_id: string; assignment_episode_id: string | null; attempt_id: string; actor_user_id: string; obligation_kind: string; provider: string | null; provider_account_id: string | null; sender_assignment_id: string | null; from_number: string | null; to_number: string | null; message_body: string | null; state: string; blocked_reason: string | null; provider_message_id: string | null; provider_status: string | null; provider_error: string | null; composition: Json; authorized_at: string | null; claim_state: string; claim_token: string | null; claim_generation: number; claimed_by: string | null; claimed_at: string | null; lease_expires_at: string | null; next_attempt_at: string; accepted_at: string | null; delivered_at: string | null; resolved_at: string | null; last_error: string | null; created_at: string; updated_at: string }
        Insert: { id?: string; org_id: string; property_id: string; assignment_episode_id?: string | null; attempt_id: string; actor_user_id: string; obligation_kind?: string; provider?: string | null; provider_account_id?: string | null; sender_assignment_id?: string | null; from_number?: string | null; to_number?: string | null; message_body?: string | null; state?: string; blocked_reason?: string | null; provider_message_id?: string | null; provider_status?: string | null; provider_error?: string | null; composition?: Json; authorized_at?: string | null; claim_state?: string; claim_token?: string | null; claim_generation?: number; claimed_by?: string | null; claimed_at?: string | null; lease_expires_at?: string | null; next_attempt_at?: string; accepted_at?: string | null; delivered_at?: string | null; resolved_at?: string | null; last_error?: string | null; created_at?: string; updated_at?: string }
        Update: { property_id?: string; assignment_episode_id?: string | null; actor_user_id?: string; obligation_kind?: string; provider?: string | null; provider_account_id?: string | null; sender_assignment_id?: string | null; from_number?: string | null; to_number?: string | null; message_body?: string | null; state?: string; blocked_reason?: string | null; provider_message_id?: string | null; provider_status?: string | null; provider_error?: string | null; composition?: Json; authorized_at?: string | null; claim_state?: string; claim_token?: string | null; claim_generation?: number; claimed_by?: string | null; claimed_at?: string | null; lease_expires_at?: string | null; next_attempt_at?: string; accepted_at?: string | null; delivered_at?: string | null; resolved_at?: string | null; last_error?: string | null; updated_at?: string }
        Relationships: []
      }

      rep_sms_obligation_audit: {
        Row: { id: string; org_id: string; obligation_id: string; actor_kind: string; actor_user_id: string | null; action: string; from_state: string | null; to_state: string | null; reason: string | null; metadata: Json; created_at: string }
        Insert: { id?: string; org_id: string; obligation_id: string; actor_kind: string; actor_user_id?: string | null; action: string; from_state?: string | null; to_state?: string | null; reason?: string | null; metadata?: Json; created_at?: string }
        Update: { actor_kind?: string; actor_user_id?: string | null; action?: string; from_state?: string | null; to_state?: string | null; reason?: string | null; metadata?: Json }
        Relationships: []
      }

      sentry_anomaly_ledger: {
        Row: {
          signal_kind: string
          source_id: string
          is_active: boolean
          claim_token: string | null
          claim_kind: string | null
          claim_expires_at: string | null
          first_detected_at: string
          last_observed_at: string
          last_emit_at: string | null
          recovered_at: string | null
        }
        Insert: {
          signal_kind: string
          source_id: string
          is_active: boolean
          claim_token?: string | null
          claim_kind?: string | null
          claim_expires_at?: string | null
          first_detected_at: string
          last_observed_at: string
          last_emit_at?: string | null
          recovered_at?: string | null
        }
        Update: {
          signal_kind?: string
          source_id?: string
          is_active?: boolean
          claim_token?: string | null
          claim_kind?: string | null
          claim_expires_at?: string | null
          first_detected_at?: string
          last_observed_at?: string
          last_emit_at?: string | null
          recovered_at?: string | null
        }
        Relationships: []
      }
      acquisition_assignment_episodes: {
        Row: {
          assignee_user_id: string
          assigned_at: string | null
          created_at: string
          ended_at: string | null
          episode_kind: string
          eligible: boolean
          first_call_activity_id: string | null
          first_call_actor_user_id: string | null
          first_call_provider_key: string | null
          first_call_started_at: string | null
          id: string
          initialized_at: string
          launch_cohort_id: string | null
          org_id: string
          property_id: string
        }
        Insert: {
          assignee_user_id: string
          assigned_at?: string | null
          created_at?: string
          ended_at?: string | null
          episode_kind: string
          eligible: boolean
          first_call_activity_id?: string | null
          first_call_actor_user_id?: string | null
          first_call_provider_key?: string | null
          first_call_started_at?: string | null
          id?: string
          initialized_at?: string
          launch_cohort_id?: string | null
          org_id: string
          property_id: string
        }
        Update: {
          assignee_user_id?: string
          assigned_at?: string | null
          created_at?: string
          ended_at?: string | null
          episode_kind?: string
          eligible?: boolean
          first_call_activity_id?: string | null
          first_call_actor_user_id?: string | null
          first_call_provider_key?: string | null
          first_call_started_at?: string | null
          id?: string
          initialized_at?: string
          launch_cohort_id?: string | null
          org_id?: string
          property_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "acquisition_assignment_episodes_activity_org_fkey"
            columns: ["first_call_activity_id", "property_id", "org_id"]
            isOneToOne: false
            referencedRelation: "call_activities"
            referencedColumns: ["id", "property_id", "org_id"]
          },
          {
            foreignKeyName: "acquisition_assignment_episodes_launch_cohort_org_fkey"
            columns: ["launch_cohort_id", "org_id"]
            isOneToOne: false
            referencedRelation: "acquisition_launch_cohorts"
            referencedColumns: ["id", "org_id"]
          },
          {
            foreignKeyName: "acquisition_assignment_episodes_property_org_fkey"
            columns: ["property_id", "org_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id", "org_id"]
          },
          {
            foreignKeyName: "acquisition_assignment_episodes_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      acquisition_attempts: {
        Row: {
          actor_user_id: string
          assignment_episode_id: string | null
          call_activity_id: string | null
          command_id: string | null
          created_at: string
          id: string
          idempotency_key: string
          note: string | null
          occurred_at: string
          org_id: string
          outcome: string | null
          property_id: string
          provider_attempt_key: string | null
          prompt_acknowledged_at: string | null
          prompt_acknowledged_via: string | null
          recorded_at: string
          recording_url: string | null
          source: string
          attempt_kind: string
        }
        Insert: {
          actor_user_id: string
          assignment_episode_id?: string | null
          attempt_kind: string
          call_activity_id?: string | null
          command_id?: string | null
          created_at?: string
          id?: string
          idempotency_key: string
          note?: string | null
          occurred_at: string
          org_id: string
          outcome?: string | null
          property_id: string
          provider_attempt_key?: string | null
          prompt_acknowledged_at?: string | null
          prompt_acknowledged_via?: string | null
          recorded_at?: string
          recording_url?: string | null
          source: string
        }
        Update: {
          actor_user_id?: string
          assignment_episode_id?: string | null
          attempt_kind?: string
          call_activity_id?: string | null
          command_id?: string | null
          created_at?: string
          id?: string
          idempotency_key?: string
          note?: string | null
          occurred_at?: string
          org_id?: string
          outcome?: string | null
          property_id?: string
          provider_attempt_key?: string | null
          recorded_at?: string
          recording_url?: string | null
          source?: string
        }
        Relationships: [
          {
            foreignKeyName: "acquisition_attempts_activity_property_org_fkey"
            columns: ["call_activity_id", "property_id", "org_id"]
            isOneToOne: false
            referencedRelation: "call_activities"
            referencedColumns: ["id", "property_id", "org_id"]
          },
          {
            foreignKeyName: "acquisition_attempts_command_org_fkey"
            columns: ["command_id", "org_id"]
            isOneToOne: false
            referencedRelation: "acquisition_commands"
            referencedColumns: ["id", "org_id"]
          },
          {
            foreignKeyName: "acquisition_attempts_episode_property_org_fkey"
            columns: ["assignment_episode_id", "property_id", "org_id"]
            isOneToOne: false
            referencedRelation: "acquisition_assignment_episodes"
            referencedColumns: ["id", "property_id", "org_id"]
          },
          {
            foreignKeyName: "acquisition_attempts_property_org_fkey"
            columns: ["property_id", "org_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id", "org_id"]
          },
          {
            foreignKeyName: "acquisition_attempts_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      acquisition_commands: {
        Row: {
          actor_kind: string
          actor_user_id: string | null
          context_key_hash: string | null
          created_at: string
          id: string
          idempotency_key: string
          operation: string
          org_id: string
          request_hash: string
          result: Json
        }
        Insert: {
          actor_kind: string
          actor_user_id?: string | null
          context_key_hash?: string | null
          created_at?: string
          id?: string
          idempotency_key: string
          operation: string
          org_id: string
          request_hash: string
          result: Json
        }
        Update: {
          actor_kind?: string
          actor_user_id?: string | null
          context_key_hash?: string | null
          created_at?: string
          id?: string
          idempotency_key?: string
          operation?: string
          org_id?: string
          request_hash?: string
          result?: Json
        }
        Relationships: [
          {
            foreignKeyName: "acquisition_commands_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      acquisition_launch_cohorts: {
        Row: {
          completed_at: string | null
          created_at: string
          created_by: string
          id: string
          member_id: string
          org_id: string
          preview_count: number
          preview_cutoff_at: string | null
          preview_fingerprint: string
          started_at: string | null
          status: string
        }
        Insert: {
          completed_at?: string | null
          created_at?: string
          created_by: string
          id?: string
          member_id: string
          org_id: string
          preview_count?: number
          preview_cutoff_at?: string | null
          preview_fingerprint: string
          started_at?: string | null
          status: string
        }
        Update: {
          completed_at?: string | null
          created_at?: string
          created_by?: string
          id?: string
          member_id?: string
          org_id?: string
          preview_count?: number
          preview_cutoff_at?: string | null
          preview_fingerprint?: string
          started_at?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "acquisition_launch_cohorts_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      acquisition_offers: {
        Row: {
          actor_user_id: string
          amount_cents: number
          assignment_episode_id: string | null
          command_id: string | null
          created_at: string
          follow_up_at: string
          follow_up_calendar_chain_id: string | null
          id: string
          idempotency_key: string
          org_id: string
          outcome: string
          outcome_at: string | null
          outcome_by: string | null
          property_id: string
          sent_at: string
          sent_via: string
          updated_at: string
        }
        Insert: {
          actor_user_id: string
          amount_cents: number
          assignment_episode_id?: string | null
          command_id?: string | null
          created_at?: string
          follow_up_at: string
          follow_up_calendar_chain_id?: string | null
          id?: string
          idempotency_key: string
          org_id: string
          outcome?: string
          outcome_at?: string | null
          outcome_by?: string | null
          property_id: string
          sent_at: string
          sent_via: string
          updated_at?: string
        }
        Update: {
          actor_user_id?: string
          amount_cents?: number
          assignment_episode_id?: string | null
          command_id?: string | null
          created_at?: string
          follow_up_at?: string
          follow_up_calendar_chain_id?: string | null
          id?: string
          idempotency_key?: string
          org_id?: string
          outcome?: string
          outcome_at?: string | null
          outcome_by?: string | null
          property_id?: string
          sent_at?: string
          sent_via?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "acquisition_offers_command_org_fkey"
            columns: ["command_id", "org_id"]
            isOneToOne: false
            referencedRelation: "acquisition_commands"
            referencedColumns: ["id", "org_id"]
          },
          {
            foreignKeyName: "acquisition_offers_episode_property_org_fkey"
            columns: ["assignment_episode_id", "property_id", "org_id"]
            isOneToOne: false
            referencedRelation: "acquisition_assignment_episodes"
            referencedColumns: ["id", "property_id", "org_id"]
          },
          {
            foreignKeyName: "acquisition_offers_property_org_fkey"
            columns: ["property_id", "org_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id", "org_id"]
          },
          {
            foreignKeyName: "acquisition_offers_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      acquisition_org_settings: {
        Row: {
          active_launch_cohort_id: string | null
          created_at: string
          launch_cutover_at: string | null
          my_leads_enabled: boolean
          needs_sequence_owner_id: string | null
          org_id: string
          settings_revision: number
          updated_at: string
        }
        Insert: {
          active_launch_cohort_id?: string | null
          created_at?: string
          launch_cutover_at?: string | null
          my_leads_enabled?: boolean
          needs_sequence_owner_id?: string | null
          org_id: string
          settings_revision?: number
          updated_at?: string
        }
        Update: {
          active_launch_cohort_id?: string | null
          created_at?: string
          launch_cutover_at?: string | null
          my_leads_enabled?: boolean
          needs_sequence_owner_id?: string | null
          org_id?: string
          settings_revision?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "acquisition_org_settings_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: true
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      acquisition_queue_states: {
        Row: {
          archive_reason: string | null
          archived_at: string | null
          archived_by: string | null
          created_at: string
          launch_cohort_id: string | null
          launch_previous_shared_status: string | null
          motivation_kind: string | null
          motivation_recorded: boolean
          motivation_recorded_at: string | null
          motivation_recorded_by: string | null
          motivation_text: string | null
          org_id: string
          property_id: string
          signed_at: string | null
          signed_by: string | null
          stage: string
          stage_entered_at: string
          updated_at: string
          version: number
        }
        Insert: {
          archive_reason?: string | null
          archived_at?: string | null
          archived_by?: string | null
          created_at?: string
          launch_cohort_id?: string | null
          launch_previous_shared_status?: string | null
          motivation_kind?: string | null
          motivation_recorded?: boolean
          motivation_recorded_at?: string | null
          motivation_recorded_by?: string | null
          motivation_text?: string | null
          org_id: string
          property_id: string
          signed_at?: string | null
          signed_by?: string | null
          stage: string
          stage_entered_at: string
          updated_at?: string
          version?: number
        }
        Update: {
          archive_reason?: string | null
          archived_at?: string | null
          archived_by?: string | null
          created_at?: string
          launch_cohort_id?: string | null
          launch_previous_shared_status?: string | null
          motivation_kind?: string | null
          motivation_recorded?: boolean
          motivation_recorded_at?: string | null
          motivation_recorded_by?: string | null
          motivation_text?: string | null
          org_id?: string
          property_id?: string
          signed_at?: string | null
          signed_by?: string | null
          stage?: string
          stage_entered_at?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "acquisition_queue_states_launch_cohort_org_fkey"
            columns: ["launch_cohort_id", "org_id"]
            isOneToOne: false
            referencedRelation: "acquisition_launch_cohorts"
            referencedColumns: ["id", "org_id"]
          },
          {
            foreignKeyName: "acquisition_queue_states_property_org_fkey"
            columns: ["property_id", "org_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id", "org_id"]
          },
        ]
      }
      agent_details: {
        Row: {
          added_at: string
          brokerage: string | null
          contact_id: string
          license_number: string | null
          org_id: string
          removed_at: string | null
        }
        Insert: {
          added_at?: string
          brokerage?: string | null
          contact_id: string
          license_number?: string | null
          org_id?: string
          removed_at?: string | null
        }
        Update: {
          added_at?: string
          brokerage?: string | null
          contact_id?: string
          license_number?: string | null
          org_id?: string
          removed_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "agent_details_contact_org_fkey"
            columns: ["contact_id", "org_id"]
            isOneToOne: true
            referencedRelation: "contacts"
            referencedColumns: ["id", "org_id"]
          },
          {
            foreignKeyName: "agent_details_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: true
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agent_details_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      // Hand-patched 2026-09-20: added classification_run_id (same
      // caveat as the ai_responder_configs block below — replace with a
      // real generated types run once local Supabase is fixed).
      ai_disposition_reviews: {
        Row: {
          ai_reason: string
          classification_run_id: string | null
          conversation_id: string
          corrected_at: string | null
          corrected_by: string | null
          corrected_disposition: string | null
          correction_reason: string | null
          created_at: string
          disposition: string
          dispo_applied: boolean
          human_reviewed_at: string | null
          human_reviewed_by: string | null
          id: string
          org_id: string
          property_id: string
          resolved_at: string | null
          reviewed_by: string | null
          source_inbound_message_id: string
          status: string
          superseded_reason: string | null
          wrong_scope: string | null
        }
        Insert: {
          ai_reason: string
          classification_run_id?: string | null
          conversation_id: string
          corrected_at?: string | null
          corrected_by?: string | null
          corrected_disposition?: string | null
          correction_reason?: string | null
          created_at?: string
          disposition: string
          dispo_applied?: boolean
          human_reviewed_at?: string | null
          human_reviewed_by?: string | null
          id?: string
          org_id: string
          property_id: string
          resolved_at?: string | null
          reviewed_by?: string | null
          source_inbound_message_id: string
          status?: string
          superseded_reason?: string | null
          wrong_scope?: string | null
        }
        Update: {
          ai_reason?: string
          classification_run_id?: string | null
          conversation_id?: string
          corrected_at?: string | null
          corrected_by?: string | null
          corrected_disposition?: string | null
          correction_reason?: string | null
          created_at?: string
          disposition?: string
          dispo_applied?: boolean
          human_reviewed_at?: string | null
          human_reviewed_by?: string | null
          id?: string
          org_id?: string
          property_id?: string
          resolved_at?: string | null
          reviewed_by?: string | null
          source_inbound_message_id?: string
          status?: string
          superseded_reason?: string | null
          wrong_scope?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ai_disposition_reviews_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_disposition_reviews_property_org_fkey"
            columns: ["property_id", "org_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id", "org_id"]
          },
          {
            foreignKeyName: "ai_disposition_reviews_source_inbound_message_id_fkey"
            columns: ["source_inbound_message_id"]
            isOneToOne: true
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_disposition_reviews_classification_run_id_fkey"
            columns: ["classification_run_id"]
            isOneToOne: false
            referencedRelation: "sms_classification_runs"
            referencedColumns: ["id"]
          },
        ]
      }
      sms_classification_runs: {
        Row: {
          conversation_id: string
          created_at: string
          decision: Json
          fallback_reason: string | null
          id: string
          latency_ms: number | null
          model: string
          org_id: string
          policy_version: string
          property_id: string
          provider: string
          resolved_outcome: string | null
          schema_version: string
          source_inbound_message_id: string
          state_hash: string
          state_version: number
          usage: Json | null
        }
        Insert: {
          conversation_id: string
          created_at?: string
          decision: Json
          fallback_reason?: string | null
          id?: string
          latency_ms?: number | null
          model: string
          org_id: string
          policy_version: string
          property_id: string
          provider: string
          resolved_outcome?: string | null
          schema_version: string
          source_inbound_message_id: string
          state_hash: string
          state_version?: number
          usage?: Json | null
        }
        Update: {
          conversation_id?: string
          created_at?: string
          decision?: Json
          fallback_reason?: string | null
          id?: string
          latency_ms?: number | null
          model?: string
          org_id?: string
          policy_version?: string
          property_id?: string
          provider?: string
          resolved_outcome?: string | null
          schema_version?: string
          source_inbound_message_id?: string
          state_hash?: string
          state_version?: number
          usage?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "sms_classification_runs_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sms_classification_runs_property_org_fkey"
            columns: ["property_id", "org_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id", "org_id"]
          },
          {
            foreignKeyName: "sms_classification_runs_source_inbound_message_id_fkey"
            columns: ["source_inbound_message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
        ]
      }
      // Hand-patched 2026-09-20 for migration 20260920120000_sms_classification_runs.sql
      // (classifier_provider/classifier_mode/classifier_fallback_max_consecutive)
      // — local Supabase couldn't apply the migration to regenerate this
      // properly (unresolved local Postgres permission issue on this
      // worktree). MUST be replaced by a real `generate_typescript_types`
      // run once that's fixed; do not trust this block as authoritative.
      ai_responder_configs: {
        Row: {
          active: boolean
          business_hours_only: boolean
          classifier_engine: string
          classifier_fallback_max_consecutive: number
          classifier_mode: string
          classifier_provider: string
          created_at: string
          created_by: string | null
          escalation_keywords: string[]
          id: string
          max_turns: number
          min_confidence: number
          model: string
          nurture_auto_drip: boolean
          nurture_drip_check_in_60_sequence_id: string | null
          nurture_drip_hot_book_appointment_sequence_id: string | null
          nurture_drip_listed_not_selling_sequence_id: string | null
          nurture_drip_maybe_later_sequence_id: string | null
          org_id: string
          outbound_mode: string
          reply_generation: string
          reply_delay_max_seconds: number
          reply_delay_min_seconds: number
          system_prompt: string
          updated_at: string
        }
        Insert: {
          active?: boolean
          business_hours_only?: boolean
          classifier_engine?: string
          classifier_fallback_max_consecutive?: number
          classifier_mode?: string
          classifier_provider?: string
          created_at?: string
          created_by?: string | null
          escalation_keywords?: string[]
          id?: string
          max_turns?: number
          min_confidence?: number
          model?: string
          nurture_auto_drip?: boolean
          nurture_drip_check_in_60_sequence_id?: string | null
          nurture_drip_hot_book_appointment_sequence_id?: string | null
          nurture_drip_listed_not_selling_sequence_id?: string | null
          nurture_drip_maybe_later_sequence_id?: string | null
          org_id: string
          outbound_mode?: string
          reply_generation?: string
          reply_delay_max_seconds?: number
          reply_delay_min_seconds?: number
          system_prompt: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          business_hours_only?: boolean
          classifier_engine?: string
          classifier_fallback_max_consecutive?: number
          classifier_mode?: string
          classifier_provider?: string
          created_at?: string
          created_by?: string | null
          escalation_keywords?: string[]
          id?: string
          max_turns?: number
          min_confidence?: number
          model?: string
          nurture_auto_drip?: boolean
          nurture_drip_check_in_60_sequence_id?: string | null
          nurture_drip_hot_book_appointment_sequence_id?: string | null
          nurture_drip_listed_not_selling_sequence_id?: string | null
          nurture_drip_maybe_later_sequence_id?: string | null
          org_id?: string
          outbound_mode?: string
          reply_generation?: string
          reply_delay_max_seconds?: number
          reply_delay_min_seconds?: number
          system_prompt?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_responder_configs_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_reply_drafts: {
        Row: {
          body: string
          conversation_id: string | null
          created_at: string
          edited_at: string | null
          edited_body: string | null
          edited_by: string | null
          id: string
          inbound_message_id: string | null
          org_id: string
          property_id: string | null
          resolution_reason: string | null
          resolved_at: string | null
          resolved_by: string | null
          run_id: string | null
          sent_message_id: string | null
          source: string
          status: string
        }
        Insert: {
          body: string
          conversation_id?: string | null
          created_at?: string
          edited_at?: string | null
          edited_body?: string | null
          edited_by?: string | null
          id?: string
          inbound_message_id?: string | null
          org_id: string
          property_id?: string | null
          resolution_reason?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          run_id?: string | null
          sent_message_id?: string | null
          source: string
          status?: string
        }
        Update: {
          body?: string
          conversation_id?: string | null
          created_at?: string
          edited_at?: string | null
          edited_body?: string | null
          edited_by?: string | null
          id?: string
          inbound_message_id?: string | null
          org_id?: string
          property_id?: string | null
          resolution_reason?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          run_id?: string | null
          sent_message_id?: string | null
          source?: string
          status?: string
        }
        Relationships: []
      }
      ai_reply_dead_letters: {
        Row: {
          body: string
          conversation_id: string | null
          created_at: string
          id: string
          inbound_message_id: string | null
          org_id: string
          property_id: string | null
          reason: string
          resolved_at: string | null
          resolution_reason: string | null
          run_id: string | null
        }
        Insert: {
          body: string
          conversation_id?: string | null
          created_at?: string
          id?: string
          inbound_message_id?: string | null
          org_id: string
          property_id?: string | null
          reason: string
          resolved_at?: string | null
          resolution_reason?: string | null
          run_id?: string | null
        }
        Update: {
          body?: string
          conversation_id?: string | null
          created_at?: string
          id?: string
          inbound_message_id?: string | null
          org_id?: string
          property_id?: string | null
          reason?: string
          resolved_at?: string | null
          resolution_reason?: string | null
          run_id?: string | null
        }
        Relationships: []
      }
      ai_response_claims: {
        Row: {
          claimed_at: string
          completed_at: string | null
          contact_id: string | null
          conversation_id: string | null
          created_at: string
          error_message: string | null
          id: string
          inbound_intent_id: string | null
          inbound_message_id: string | null
          lease_expires_at: string
          org_id: string
          outcome: string | null
          outbound_message_id: string | null
          property_id: string | null
          response_kind: string
          status: string
          updated_at: string
        }
        Insert: {
          claimed_at?: string
          completed_at?: string | null
          contact_id?: string | null
          conversation_id?: string | null
          created_at?: string
          error_message?: string | null
          id?: string
          inbound_intent_id?: string | null
          inbound_message_id?: string | null
          lease_expires_at?: string
          org_id: string
          outcome?: string | null
          outbound_message_id?: string | null
          property_id?: string | null
          response_kind?: string
          status?: string
          updated_at?: string
        }
        Update: {
          claimed_at?: string
          completed_at?: string | null
          contact_id?: string | null
          conversation_id?: string | null
          created_at?: string
          error_message?: string | null
          id?: string
          inbound_intent_id?: string | null
          inbound_message_id?: string | null
          lease_expires_at?: string
          org_id?: string
          outcome?: string | null
          outbound_message_id?: string | null
          property_id?: string | null
          response_kind?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_response_claims_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_response_claims_inbound_intent_id_fkey"
            columns: ["inbound_intent_id"]
            isOneToOne: false
            referencedRelation: "sms_inbound_intents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_response_claims_inbound_message_id_fkey"
            columns: ["inbound_message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_response_claims_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_response_claims_outbound_message_id_fkey"
            columns: ["outbound_message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_response_claims_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      call_activities: {
        Row: {
          call_purpose: "customer" | "internal_training"
          contact_id: string | null
          created_at: string
          dialer_batch_item_id: string | null
          disposition: string | null
          do_not_call_requested: boolean
          duration_seconds: number | null
          provider_ended_at: string | null
          talk_duration_seconds: number | null
          recording_expected: boolean | null
          seller_speech_seconds_measured: number | null
          seller_speech_seconds_estimated: number | null
          seller_speech_confidence: "full" | "partial" | "low" | null
          provider_recording_url: string | null
          provider_voicemail_transcript: string | null
          provider_voicemail_url: string | null
          ended_at: string | null
          error_code: string | null
          error_message: string | null
          id: string
          jitter_attempt_id: string
          jitter_session_id: string | null
          operator_user_id: string | null
          org_id: string
          outcome: string | null
          property_id: string | null
          provider: string
          provider_call_id: string | null
          raw_event_count: number
          recording_status: string
          direction: string
          notes: string | null
          recording_path: string | null
          phone_e164: string | null
          started_at: string | null
          summary_status: string
          transcript_status: string
          updated_at: string
          wrap_token: string | null
        }
        Insert: {
          call_purpose?: "customer" | "internal_training"
          contact_id: string | null
          created_at?: string
          dialer_batch_item_id?: string | null
          disposition?: string | null
          do_not_call_requested?: boolean
          duration_seconds?: number | null
          provider_ended_at?: string | null
          talk_duration_seconds?: number | null
          recording_expected?: boolean | null
          seller_speech_seconds_measured?: number | null
          seller_speech_seconds_estimated?: number | null
          seller_speech_confidence?: "full" | "partial" | "low" | null
          provider_recording_url?: string | null
          provider_voicemail_transcript?: string | null
          provider_voicemail_url?: string | null
          ended_at?: string | null
          error_code?: string | null
          error_message?: string | null
          id?: string
          jitter_attempt_id: string
          jitter_session_id?: string | null
          operator_user_id?: string | null
          org_id: string
          outcome?: string | null
          property_id?: string | null
          provider?: string
          provider_call_id?: string | null
          raw_event_count?: number
          recording_status?: string
          direction?: string
          notes?: string | null
          recording_path?: string | null
          phone_e164?: string | null
          started_at?: string | null
          summary_status?: string
          transcript_status?: string
          updated_at?: string
          wrap_token?: string | null
        }
        Update: {
          call_purpose?: "customer" | "internal_training"
          contact_id?: string | null
          created_at?: string
          dialer_batch_item_id?: string | null
          disposition?: string | null
          do_not_call_requested?: boolean
          duration_seconds?: number | null
          provider_ended_at?: string | null
          talk_duration_seconds?: number | null
          recording_expected?: boolean | null
          seller_speech_seconds_measured?: number | null
          seller_speech_seconds_estimated?: number | null
          seller_speech_confidence?: "full" | "partial" | "low" | null
          provider_recording_url?: string | null
          provider_voicemail_transcript?: string | null
          provider_voicemail_url?: string | null
          ended_at?: string | null
          error_code?: string | null
          error_message?: string | null
          id?: string
          jitter_attempt_id?: string
          jitter_session_id?: string | null
          operator_user_id?: string | null
          org_id?: string
          outcome?: string | null
          property_id?: string | null
          provider?: string
          provider_call_id?: string | null
          raw_event_count?: number
          recording_status?: string
          direction?: string
          notes?: string | null
          recording_path?: string | null
          phone_e164?: string | null
          started_at?: string | null
          summary_status?: string
          transcript_status?: string
          updated_at?: string
          wrap_token?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "call_activities_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "call_activities_dialer_batch_item_id_fkey"
            columns: ["dialer_batch_item_id"]
            isOneToOne: false
            referencedRelation: "dialer_batch_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "call_activities_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "call_activities_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      call_recordings: {
        Row: {
          call_activity_id: string
          created_at: string
          duration_seconds: number | null
          error_code: string | null
          error_message: string | null
          id: string
          status: string
          storage_path: string | null
          updated_at: string
        }
        Insert: {
          call_activity_id: string
          created_at?: string
          duration_seconds?: number | null
          error_code?: string | null
          error_message?: string | null
          id?: string
          status?: string
          storage_path?: string | null
          updated_at?: string
        }
        Update: {
          call_activity_id?: string
          created_at?: string
          duration_seconds?: number | null
          error_code?: string | null
          error_message?: string | null
          id?: string
          status?: string
          storage_path?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "call_recordings_call_activity_id_fkey"
            columns: ["call_activity_id"]
            isOneToOne: false
            referencedRelation: "call_activities"
            referencedColumns: ["id"]
          },
        ]
      }
      call_transcripts: {
        Row: {
          call_activity_id: string
          created_at: string
          error_code: string | null
          error_message: string | null
          id: string
          language: string | null
          status: string
          summary: string | null
          summary_error_code: string | null
          summary_error_message: string | null
          summary_status: string
          text: string | null
          updated_at: string
        }
        Insert: {
          call_activity_id: string
          created_at?: string
          error_code?: string | null
          error_message?: string | null
          id?: string
          language?: string | null
          status?: string
          summary?: string | null
          summary_error_code?: string | null
          summary_error_message?: string | null
          summary_status?: string
          text?: string | null
          updated_at?: string
        }
        Update: {
          call_activity_id?: string
          created_at?: string
          error_code?: string | null
          error_message?: string | null
          id?: string
          language?: string | null
          status?: string
          summary?: string | null
          summary_error_code?: string | null
          summary_error_message?: string | null
          summary_status?: string
          text?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "call_transcripts_call_activity_id_fkey"
            columns: ["call_activity_id"]
            isOneToOne: false
            referencedRelation: "call_activities"
            referencedColumns: ["id"]
          },
        ]
      }
      campaign_sender_numbers: {
        Row: {
          campaign_id: string
          created_at: string
          org_id: string
          paused_at: string | null
          phone_e164: string
          position: number
          provider: string
        }
        Insert: {
          campaign_id: string
          created_at?: string
          org_id: string
          paused_at?: string | null
          phone_e164: string
          position: number
          provider: string
        }
        Update: {
          campaign_id?: string
          created_at?: string
          org_id?: string
          paused_at?: string | null
          phone_e164?: string
          position?: number
          provider?: string
        }
        Relationships: [
          {
            foreignKeyName: "campaign_sender_numbers_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_sender_numbers_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      campaigns: {
        Row: {
          archived_at: string | null
          audience_snapshot: Json | null
          body: string | null
          channel: string
          created_at: string
          created_by: string | null
          description: string | null
          id: string
          name: string
          org_id: string
          pace_seconds: number | null
          provider_campaign_external_id: string | null
          provider_campaign_name: string | null
          sender_number: string | null
          sender_provider: string | null
          skip_if_contacted: boolean
          status: string
          template_category: string | null
          updated_at: string
        }
        Insert: {
          archived_at?: string | null
          audience_snapshot?: Json | null
          body?: string | null
          channel?: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          name: string
          org_id: string
          pace_seconds?: number | null
          provider_campaign_external_id?: string | null
          provider_campaign_name?: string | null
          sender_number?: string | null
          sender_provider?: string | null
          skip_if_contacted?: boolean
          status?: string
          template_category?: string | null
          updated_at?: string
        }
        Update: {
          archived_at?: string | null
          audience_snapshot?: Json | null
          body?: string | null
          channel?: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          name?: string
          org_id?: string
          pace_seconds?: number | null
          provider_campaign_external_id?: string | null
          provider_campaign_name?: string | null
          sender_number?: string | null
          sender_provider?: string | null
          skip_if_contacted?: boolean
          status?: string
          template_category?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "campaigns_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      campaign_delivery_settings: {
        Row: {
          campaign_id: string
          created_at: string
          from_address: string
          id: string
          org_id: string
          provider: string
          provider_campaign_id: string | null
          provider_campaign_name: string | null
          sender_number: string
          updated_at: string
        }
        Insert: {
          campaign_id: string
          created_at?: string
          from_address: string
          id?: string
          org_id: string
          provider: string
          provider_campaign_id?: string | null
          provider_campaign_name?: string | null
          sender_number: string
          updated_at?: string
        }
        Update: {
          campaign_id?: string
          created_at?: string
          from_address?: string
          id?: string
          org_id?: string
          provider?: string
          provider_campaign_id?: string | null
          provider_campaign_name?: string | null
          sender_number?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "campaign_delivery_settings_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: true
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_delivery_settings_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      campaign_recipients: {
        Row: {
          campaign_id: string
          contact_id: string | null
          created_at: string
          id: string
          property_id: string
        }
        Insert: {
          campaign_id: string
          contact_id?: string | null
          created_at?: string
          id?: string
          property_id: string
        }
        Update: {
          campaign_id?: string
          contact_id?: string | null
          created_at?: string
          id?: string
          property_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "campaign_recipients_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_recipients_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_recipients_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      cass_cache: {
        Row: {
          cass_response: Json
          org_id: string
          raw_address: string
          verified_at: string
        }
        Insert: {
          cass_response: Json
          org_id?: string
          raw_address: string
          verified_at?: string
        }
        Update: {
          cass_response?: Json
          org_id?: string
          raw_address?: string
          verified_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "cass_cache_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      cass_job_authorizations: {
        Row: {
          authorized_at: string
          job_id: string
          org_id: string
          property_ids: string[]
          purpose: string
          request_key: string
          requested_by: string | null
          source_job_id: string | null
          start_claim_token: string | null
          start_claimed_at: string | null
        }
        Insert: {
          authorized_at?: string
          job_id: string
          org_id: string
          property_ids: string[]
          purpose: string
          request_key: string
          requested_by?: string | null
          source_job_id?: string | null
          start_claim_token?: string | null
          start_claimed_at?: string | null
        }
        Update: {
          authorized_at?: string
          job_id?: string
          org_id?: string
          property_ids?: string[]
          purpose?: string
          request_key?: string
          requested_by?: string | null
          source_job_id?: string | null
          start_claim_token?: string | null
          start_claimed_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "cass_job_authorizations_job_org_fkey"
            columns: ["job_id", "org_id"]
            isOneToOne: true
            referencedRelation: "jobs"
            referencedColumns: ["id", "org_id"]
          },
          {
            foreignKeyName: "cass_job_authorizations_source_org_fkey"
            columns: ["source_job_id", "org_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id", "org_id"]
          },
        ]
      }
      cass_property_lookup_outcomes: {
        Row: {
          attempt_count: number
          completed_at: string | null
          created_at: string
          error_message: string | null
          job_id: string
          org_id: string
          outcome: string | null
          property_id: string | null
          property_key: string
          provider_id: string
          result_payload: Json | null
          state: string
        }
        Insert: {
          attempt_count?: number
          completed_at?: string | null
          created_at?: string
          error_message?: string | null
          job_id: string
          org_id: string
          outcome?: string | null
          property_id?: string | null
          property_key: string
          provider_id: string
          result_payload?: Json | null
          state: string
        }
        Update: {
          attempt_count?: number
          completed_at?: string | null
          created_at?: string
          error_message?: string | null
          job_id?: string
          org_id?: string
          outcome?: string | null
          property_id?: string | null
          property_key?: string
          provider_id?: string
          result_payload?: Json | null
          state?: string
        }
        Relationships: [
          {
            foreignKeyName: "cass_property_lookup_outcomes_job_org_fkey"
            columns: ["job_id", "org_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id", "org_id"]
          },
          {
            foreignKeyName: "cass_property_lookup_outcomes_property_org_fkey"
            columns: ["property_id", "org_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id", "org_id"]
          },
        ]
      }
      consent_events: {
        Row: {
          channel: string
          contact_id: string
          created_at: string
          event_type: string
          id: string
          idempotency_key: string | null
          occurred_at: string
          org_id: string
          source: string | null
          source_detail: Json | null
        }
        Insert: {
          channel: string
          contact_id: string
          created_at?: string
          event_type: string
          id?: string
          idempotency_key?: string | null
          occurred_at?: string
          org_id?: string
          source?: string | null
          source_detail?: Json | null
        }
        Update: {
          channel?: string
          contact_id?: string
          created_at?: string
          event_type?: string
          id?: string
          idempotency_key?: string | null
          occurred_at?: string
          org_id?: string
          source?: string | null
          source_detail?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "consent_events_contact_org_fkey"
            columns: ["contact_id", "org_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id", "org_id"]
          },
          {
            foreignKeyName: "consent_events_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "consent_events_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      contacts: {
        Row: {
          search_text: string | null
          phone_digits: string | null
          contact_type: string
          created_at: string
          do_not_contact: boolean
          email: string | null
          email_opted_out: boolean
          email_opted_out_at: string | null
          entity_name: string | null
          first_name: string | null
          id: string
          last_name: string | null
          notes: string | null
          org_id: string
          phone_1: string | null
          phone_1_type: string
          phone_2: string | null
          phone_2_type: string
          phone_3: string | null
          phone_3_type: string
          main_phone_e164: string | null
          main_phone_set_at: string | null
          main_phone_set_by: string | null
          sms_opted_out: boolean
          sms_opted_out_at: string | null
        }
        Insert: {
          search_text?: string | null
          phone_digits?: string | null
          contact_type?: string
          created_at?: string
          do_not_contact?: boolean
          email?: string | null
          email_opted_out?: boolean
          email_opted_out_at?: string | null
          entity_name?: string | null
          first_name?: string | null
          id?: string
          last_name?: string | null
          notes?: string | null
          org_id?: string
          phone_1?: string | null
          phone_1_type?: string
          phone_2?: string | null
          phone_2_type?: string
          phone_3?: string | null
          phone_3_type?: string
          main_phone_e164?: string | null
          main_phone_set_at?: string | null
          main_phone_set_by?: string | null
          sms_opted_out?: boolean
          sms_opted_out_at?: string | null
        }
        Update: {
          search_text?: string | null
          phone_digits?: string | null
          contact_type?: string
          created_at?: string
          do_not_contact?: boolean
          email?: string | null
          email_opted_out?: boolean
          email_opted_out_at?: string | null
          entity_name?: string | null
          first_name?: string | null
          id?: string
          last_name?: string | null
          notes?: string | null
          org_id?: string
          phone_1?: string | null
          phone_1_type?: string
          phone_2?: string | null
          phone_2_type?: string
          phone_3?: string | null
          phone_3_type?: string
          main_phone_e164?: string | null
          main_phone_set_at?: string | null
          main_phone_set_by?: string | null
          sms_opted_out?: boolean
          sms_opted_out_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "contacts_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      counties: {
        Row: {
          created_at: string
          fips_code: string | null
          id: string
          market: string
          name: string
          state: string
        }
        Insert: {
          created_at?: string
          fips_code?: string | null
          id?: string
          market: string
          name: string
          state: string
        }
        Update: {
          created_at?: string
          fips_code?: string | null
          id?: string
          market?: string
          name?: string
          state?: string
        }
        Relationships: []
      }
      csv_import_consent_outcomes: {
        Row: {
          consent_event_id: string
          contact_id: string
          created_at: string
          job_id: string
          org_id: string
        }
        Insert: {
          consent_event_id: string
          contact_id: string
          created_at?: string
          job_id: string
          org_id: string
        }
        Update: {
          consent_event_id?: string
          contact_id?: string
          created_at?: string
          job_id?: string
          org_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "csv_import_consent_outcomes_consent_event_id_fkey"
            columns: ["consent_event_id"]
            isOneToOne: true
            referencedRelation: "consent_events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "csv_import_consent_outcomes_contact_org_fkey"
            columns: ["contact_id", "org_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id", "org_id"]
          },
          {
            foreignKeyName: "csv_import_consent_outcomes_job_org_fkey"
            columns: ["job_id", "org_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id", "org_id"]
          },
        ]
      }
      csv_import_job_provenance: {
        Row: {
          classify_line_types: boolean
          county_id: string
          created_at: string
          csv_import_id: string
          dataset_sha256: string
          dataset_version: number
          expected_dnc_rows: number
          expected_total_rows: number
          job_id: string
          list_id: string | null
          list_name: string | null
          list_resolution_error: string | null
          mapping: Json
          market: string
          org_id: string
          request_cass: boolean
          requested_by: string | null
          review_contract_sha256: string
          sequence_id: string | null
          sms_consent: boolean
          source: string
          storage_path: string
        }
        Insert: {
          classify_line_types?: boolean
          county_id: string
          created_at?: string
          csv_import_id: string
          dataset_sha256: string
          dataset_version: number
          expected_dnc_rows?: number
          expected_total_rows: number
          job_id: string
          list_id?: string | null
          list_name?: string | null
          list_resolution_error?: string | null
          mapping: Json
          market: string
          org_id: string
          request_cass?: boolean
          requested_by?: string | null
          review_contract_sha256: string
          sequence_id?: string | null
          sms_consent?: boolean
          source: string
          storage_path: string
        }
        Update: {
          classify_line_types?: boolean
          county_id?: string
          created_at?: string
          csv_import_id?: string
          dataset_sha256?: string
          dataset_version?: number
          expected_dnc_rows?: number
          expected_total_rows?: number
          job_id?: string
          list_id?: string | null
          list_name?: string | null
          list_resolution_error?: string | null
          mapping?: Json
          market?: string
          org_id?: string
          request_cass?: boolean
          requested_by?: string | null
          review_contract_sha256?: string
          sequence_id?: string | null
          sms_consent?: boolean
          source?: string
          storage_path?: string
        }
        Relationships: [
          {
            foreignKeyName: "csv_import_job_provenance_import_org_fkey"
            columns: ["csv_import_id", "org_id"]
            isOneToOne: false
            referencedRelation: "csv_imports"
            referencedColumns: ["id", "org_id"]
          },
          {
            foreignKeyName: "csv_import_job_provenance_job_org_fkey"
            columns: ["job_id", "org_id"]
            isOneToOne: true
            referencedRelation: "jobs"
            referencedColumns: ["id", "org_id"]
          },
          {
            foreignKeyName: "csv_import_job_provenance_list_fkey"
            columns: ["list_id"]
            isOneToOne: false
            referencedRelation: "lists"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "csv_import_job_provenance_sequence_fkey"
            columns: ["sequence_id"]
            isOneToOne: false
            referencedRelation: "sequences"
            referencedColumns: ["id"]
          },
        ]
      }
      csv_import_line_type_outcomes: {
        Row: {
          claimed_at: string
          completed_at: string | null
          created_at: string
          job_id: string
          job_retry_count: number
          last_error: string | null
          line_type: string | null
          lookup_attempts: number
          org_id: string
          outcome: string | null
          phone_e164: string
          provider_http_status: number | null
          state: string
        }
        Insert: {
          claimed_at?: string
          completed_at?: string | null
          created_at?: string
          job_id: string
          job_retry_count: number
          last_error?: string | null
          line_type?: string | null
          lookup_attempts?: number
          org_id: string
          outcome?: string | null
          phone_e164: string
          provider_http_status?: number | null
          state: string
        }
        Update: {
          claimed_at?: string
          completed_at?: string | null
          created_at?: string
          job_id?: string
          job_retry_count?: number
          last_error?: string | null
          line_type?: string | null
          lookup_attempts?: number
          org_id?: string
          outcome?: string | null
          phone_e164?: string
          provider_http_status?: number | null
          state?: string
        }
        Relationships: [
          {
            foreignKeyName: "csv_import_line_type_outcomes_job_org_fkey"
            columns: ["job_id", "org_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id", "org_id"]
          },
        ]
      }
      csv_import_contact_outcomes: {
        Row: {
          contact_id: string
          created_at: string
          job_id: string
          org_id: string
          property_id: string
          source_identity: string
        }
        Insert: {
          contact_id: string
          created_at?: string
          job_id: string
          org_id: string
          property_id: string
          source_identity: string
        }
        Update: {
          contact_id?: string
          created_at?: string
          job_id?: string
          org_id?: string
          property_id?: string
          source_identity?: string
        }
        Relationships: [
          {
            foreignKeyName: "csv_import_contact_outcomes_job_org_fkey"
            columns: ["job_id", "org_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id", "org_id"]
          },
          {
            foreignKeyName: "csv_import_contact_outcomes_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "csv_import_contact_outcomes_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "csv_import_contact_outcomes_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      csv_import_row_outcomes: {
        Row: {
          created_at: string
          csv_import_id: string
          job_id: string
          org_id: string
          original_outcome: string
          property_id: string
          source_row_index: number
        }
        Insert: {
          created_at?: string
          csv_import_id: string
          job_id: string
          org_id: string
          original_outcome: string
          property_id: string
          source_row_index: number
        }
        Update: {
          created_at?: string
          csv_import_id?: string
          job_id?: string
          org_id?: string
          original_outcome?: string
          property_id?: string
          source_row_index?: number
        }
        Relationships: [
          {
            foreignKeyName: "csv_import_row_outcomes_import_org_fkey"
            columns: ["csv_import_id", "org_id"]
            isOneToOne: false
            referencedRelation: "csv_imports"
            referencedColumns: ["id", "org_id"]
          },
          {
            foreignKeyName: "csv_import_row_outcomes_job_org_fkey"
            columns: ["job_id", "org_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id", "org_id"]
          },
          {
            foreignKeyName: "csv_import_row_outcomes_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      csv_imports: {
        Row: {
          county_id: string | null
          created_at: string
          dataset_sha256: string | null
          dataset_version: number | null
          dnc_rows: number
          errors: Json | null
          failed_rows: number
          filename: string | null
          id: string
          inserted_agents: number
          inserted_homeowners: number
          inserted_properties: number
          market: string | null
          org_id: string
          skipped_duplicates: number
          source: string | null
          storage_path: string | null
          total_rows: number
          user_id: string | null
        }
        Insert: {
          county_id?: string | null
          created_at?: string
          dataset_sha256?: string | null
          dataset_version?: number | null
          dnc_rows?: number
          errors?: Json | null
          failed_rows?: number
          filename?: string | null
          id?: string
          inserted_agents?: number
          inserted_homeowners?: number
          inserted_properties?: number
          market?: string | null
          org_id?: string
          skipped_duplicates?: number
          source?: string | null
          storage_path?: string | null
          total_rows?: number
          user_id?: string | null
        }
        Update: {
          county_id?: string | null
          created_at?: string
          dataset_sha256?: string | null
          dataset_version?: number | null
          dnc_rows?: number
          errors?: Json | null
          failed_rows?: number
          filename?: string | null
          id?: string
          inserted_agents?: number
          inserted_homeowners?: number
          inserted_properties?: number
          market?: string | null
          org_id?: string
          skipped_duplicates?: number
          source?: string | null
          storage_path?: string | null
          total_rows?: number
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "csv_imports_county_id_fkey"
            columns: ["county_id"]
            isOneToOne: false
            referencedRelation: "counties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "csv_imports_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      dialer_batch_items: {
        Row: {
          batch_id: string
          calling_window_end_hour: number
          calling_window_start_hour: number
          contact_id: string
          created_at: string
          id: string
          last_call_activity_id: string | null
          phone_e164: string
          phone_label: string
          property_id: string
          sort_order: number
          state: string
          status: string
          timezone: string
          updated_at: string
        }
        Insert: {
          batch_id: string
          calling_window_end_hour?: number
          calling_window_start_hour?: number
          contact_id: string
          created_at?: string
          id?: string
          last_call_activity_id?: string | null
          phone_e164: string
          phone_label: string
          property_id: string
          sort_order?: number
          state: string
          status?: string
          timezone: string
          updated_at?: string
        }
        Update: {
          batch_id?: string
          calling_window_end_hour?: number
          calling_window_start_hour?: number
          contact_id?: string
          created_at?: string
          id?: string
          last_call_activity_id?: string | null
          phone_e164?: string
          phone_label?: string
          property_id?: string
          sort_order?: number
          state?: string
          status?: string
          timezone?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "dialer_batch_items_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "dialer_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dialer_batch_items_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dialer_batch_items_last_call_activity_id_fkey"
            columns: ["last_call_activity_id"]
            isOneToOne: false
            referencedRelation: "call_activities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dialer_batch_items_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      dialer_batches: {
        Row: {
          claim_generation: number
          claimed_at: string | null
          completed_at: string | null
          created_at: string
          created_by_user_id: string | null
          id: string
          jitter_session_id: string | null
          org_id: string
          source_kind: string
          source_meta: Json
          status: string
          title: string | null
          updated_at: string
        }
        Insert: {
          claim_generation?: number
          claimed_at?: string | null
          completed_at?: string | null
          created_at?: string
          created_by_user_id?: string | null
          id?: string
          jitter_session_id?: string | null
          org_id: string
          source_kind: string
          source_meta?: Json
          status?: string
          title?: string | null
          updated_at?: string
        }
        Update: {
          claim_generation?: number
          claimed_at?: string | null
          completed_at?: string | null
          created_at?: string
          created_by_user_id?: string | null
          id?: string
          jitter_session_id?: string | null
          org_id?: string
          source_kind?: string
          source_meta?: Json
          status?: string
          title?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "dialer_batches_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      fips_codes: {
        Row: {
          county_name: string
          fips_code: string
          state_code: string
        }
        Insert: {
          county_name: string
          fips_code: string
          state_code: string
        }
        Update: {
          county_name?: string
          fips_code?: string
          state_code?: string
        }
        Relationships: []
      }
      homeowner_details: {
        Row: {
          added_at: string
          contact_id: string
          mailing_address: string | null
          mailing_city: string | null
          mailing_state: string | null
          mailing_zip: string | null
          org_id: string
          removed_at: string | null
        }
        Insert: {
          added_at?: string
          contact_id: string
          mailing_address?: string | null
          mailing_city?: string | null
          mailing_state?: string | null
          mailing_zip?: string | null
          org_id?: string
          removed_at?: string | null
        }
        Update: {
          added_at?: string
          contact_id?: string
          mailing_address?: string | null
          mailing_city?: string | null
          mailing_state?: string | null
          mailing_zip?: string | null
          org_id?: string
          removed_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "homeowner_details_contact_org_fkey"
            columns: ["contact_id", "org_id"]
            isOneToOne: true
            referencedRelation: "contacts"
            referencedColumns: ["id", "org_id"]
          },
          {
            foreignKeyName: "homeowner_details_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: true
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "homeowner_details_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      // Hand-inserted for migration 20261008300100_jev_action_undo.sql.
      jev_action_undo: {
        Row: {
          action: string
          applied_dispo: string
          classification_run_id: string | null
          created_at: string
          id: string
          org_id: string
          applied_follow_up_at: string | null
          paused_enrollment_ids: string[]
          prior_follow_up_at: string | null
          prior_outreach_dispo: string | null
          property_id: string
          recorded_revision: number | null
          source_inbound_message_id: string
          undone_at: string | null
          undone_by: string | null
        }
        Insert: {
          action: string
          applied_dispo: string
          classification_run_id?: string | null
          created_at?: string
          id?: string
          org_id: string
          applied_follow_up_at?: string | null
          paused_enrollment_ids?: string[]
          prior_follow_up_at?: string | null
          prior_outreach_dispo?: string | null
          property_id: string
          recorded_revision?: number | null
          source_inbound_message_id: string
          undone_at?: string | null
          undone_by?: string | null
        }
        Update: {
          action?: string
          applied_dispo?: string
          classification_run_id?: string | null
          created_at?: string
          id?: string
          org_id?: string
          applied_follow_up_at?: string | null
          paused_enrollment_ids?: string[]
          prior_follow_up_at?: string | null
          prior_outreach_dispo?: string | null
          property_id?: string
          recorded_revision?: number | null
          source_inbound_message_id?: string
          undone_at?: string | null
          undone_by?: string | null
        }
        Relationships: []
      }
      jev_lead_decisions: {
        Row: {
          classification_run_id: string
          conversation_id: string
          created_at: string
          human_reviewed_at: string | null
          human_reviewed_by: string | null
          id: string
          native_confidence: number | null
          org_id: string
          property_id: string
          proposed_outcome: string
          resolution_reason: string | null
          resolved_at: string | null
          resolved_by: string | null
          resolved_outcome: string | null
          source_inbound_message_id: string
          status: string
          superseded_reason: string | null
          threshold_at_decision: number | null
          threshold_version: number | null
        }
        Insert: {
          classification_run_id: string
          conversation_id: string
          created_at?: string
          human_reviewed_at?: string | null
          human_reviewed_by?: string | null
          id?: string
          native_confidence?: number | null
          org_id: string
          property_id: string
          proposed_outcome: string
          resolution_reason?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          resolved_outcome?: string | null
          source_inbound_message_id: string
          status?: string
          superseded_reason?: string | null
          threshold_at_decision?: number | null
          threshold_version?: number | null
        }
        Update: {
          classification_run_id?: string
          conversation_id?: string
          created_at?: string
          human_reviewed_at?: string | null
          human_reviewed_by?: string | null
          id?: string
          native_confidence?: number | null
          org_id?: string
          property_id?: string
          proposed_outcome?: string
          resolution_reason?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          resolved_outcome?: string | null
          source_inbound_message_id?: string
          status?: string
          superseded_reason?: string | null
          threshold_at_decision?: number | null
          threshold_version?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "jev_lead_decisions_classification_run_id_fkey"
            columns: ["classification_run_id"]
            isOneToOne: false
            referencedRelation: "sms_classification_runs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "jev_lead_decisions_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "jev_lead_decisions_property_org_fkey"
            columns: ["property_id", "org_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id", "org_id"]
          },
          {
            foreignKeyName: "jev_lead_decisions_source_inbound_message_id_fkey"
            columns: ["source_inbound_message_id"]
            isOneToOne: true
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
        ]
      }
      jev_outcome_threshold_history: {
        Row: {
          new_automation_enabled: boolean
          previous_automation_enabled: boolean | null
          changed_at: string
          changed_by: string | null
          id: string
          idempotency_key: string | null
          new_min_confidence: number
          org_id: string
          outcome: string
          previous_min_confidence: number | null
          threshold_id: string | null
          version: number
        }
        Insert: {
          new_automation_enabled: boolean
          previous_automation_enabled?: boolean | null
          changed_at?: string
          changed_by?: string | null
          id?: string
          idempotency_key?: string | null
          new_min_confidence: number
          org_id: string
          outcome: string
          previous_min_confidence?: number | null
          threshold_id?: string | null
          version: number
        }
        Update: {
          new_automation_enabled?: boolean
          previous_automation_enabled?: boolean | null
          changed_at?: string
          changed_by?: string | null
          id?: string
          idempotency_key?: string | null
          new_min_confidence?: number
          org_id?: string
          outcome?: string
          previous_min_confidence?: number | null
          threshold_id?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "jev_outcome_threshold_history_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "jev_outcome_threshold_history_threshold_id_fkey"
            columns: ["threshold_id"]
            isOneToOne: false
            referencedRelation: "jev_outcome_thresholds"
            referencedColumns: ["id"]
          },
        ]
      }
      jev_outcome_thresholds: {
        Row: {
          automation_enabled: boolean
          id: string
          min_confidence: number
          org_id: string
          outcome: string
          updated_at: string
          updated_by: string | null
          version: number
        }
        Insert: {
          automation_enabled?: boolean
          id?: string
          min_confidence: number
          org_id: string
          outcome: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Update: {
          automation_enabled?: boolean
          id?: string
          min_confidence?: number
          org_id?: string
          outcome?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "jev_outcome_thresholds_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      job_items: {
        Row: {
          contact_id: string | null
          compliance_locked: boolean
          error_class: string | null
          error_message: string | null
          id: string
          input_payload: Json | null
          item_key: string | null
          job_id: string
          message_id: string | null
          org_id: string
          output_payload: Json | null
          processed_at: string | null
          property_id: string | null
          retry_count: number
          source_row_index: number | null
          status: string
        }
        Insert: {
          contact_id?: string | null
          compliance_locked?: boolean
          error_class?: string | null
          error_message?: string | null
          id?: string
          input_payload?: Json | null
          item_key?: string | null
          job_id: string
          message_id?: string | null
          org_id?: string
          output_payload?: Json | null
          processed_at?: string | null
          property_id?: string | null
          retry_count?: number
          source_row_index?: number | null
          status?: string
        }
        Update: {
          contact_id?: string | null
          compliance_locked?: boolean
          error_class?: string | null
          error_message?: string | null
          id?: string
          input_payload?: Json | null
          item_key?: string | null
          job_id?: string
          message_id?: string | null
          org_id?: string
          output_payload?: Json | null
          processed_at?: string | null
          property_id?: string | null
          retry_count?: number
          source_row_index?: number | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "job_items_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_items_job_org_fkey"
            columns: ["job_id", "org_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id", "org_id"]
          },
          {
            foreignKeyName: "job_items_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_items_property_org_fkey"
            columns: ["property_id", "org_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id", "org_id"]
          },
        ]
      }
      jobs: {
        Row: {
          completed_at: string | null
          created_at: string
          created_by: string | null
          description: string | null
          error_class: string | null
          error_message: string | null
          failed_items: number
          id: string
          idempotency_key: string | null
          input_params: Json | null
          max_retries: number
          org_id: string
          parent_job_id: string | null
          processed_items: number
          provider: string | null
          provider_run_id: string | null
          provider_webhook_secret: string | null
          related_import_id: string | null
          result_summary: Json | null
          retry_count: number
          started_at: string | null
          status: string
          succeeded_items: number
          title: string | null
          total_items: number
          type: string
          worker_heartbeat_at: string | null
          workflow_claim_token: string | null
        }
        Insert: {
          completed_at?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          error_class?: string | null
          error_message?: string | null
          failed_items?: number
          id?: string
          idempotency_key?: string | null
          input_params?: Json | null
          max_retries?: number
          org_id?: string
          parent_job_id?: string | null
          processed_items?: number
          provider?: string | null
          provider_run_id?: string | null
          provider_webhook_secret?: string | null
          related_import_id?: string | null
          result_summary?: Json | null
          retry_count?: number
          started_at?: string | null
          status?: string
          succeeded_items?: number
          title?: string | null
          total_items?: number
          type: string
          worker_heartbeat_at?: string | null
          workflow_claim_token?: string | null
        }
        Update: {
          completed_at?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          error_class?: string | null
          error_message?: string | null
          failed_items?: number
          id?: string
          idempotency_key?: string | null
          input_params?: Json | null
          max_retries?: number
          org_id?: string
          parent_job_id?: string | null
          processed_items?: number
          provider?: string | null
          provider_run_id?: string | null
          provider_webhook_secret?: string | null
          related_import_id?: string | null
          result_summary?: Json | null
          retry_count?: number
          started_at?: string | null
          status?: string
          succeeded_items?: number
          title?: string | null
          total_items?: number
          type?: string
          worker_heartbeat_at?: string | null
          workflow_claim_token?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "jobs_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "jobs_parent_job_id_fkey"
            columns: ["parent_job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "jobs_related_import_id_fkey"
            columns: ["related_import_id"]
            isOneToOne: false
            referencedRelation: "csv_imports"
            referencedColumns: ["id"]
          },
        ]
      }
      // Hand-added for migration 20261008250000_luna_suggestions.sql.
      luna_suggestions: {
        Row: {
          accepted_at: string | null
          accepted_by: string | null
          applied_outcome: string | null
          confidence: number
          created_at: string
          id: string
          inbound_message_id: string
          model: string
          org_id: string
          outcome: string
          property_id: string
          rejected_at: string | null
          rejected_by: string | null
        }
        Insert: {
          accepted_at?: string | null
          accepted_by?: string | null
          applied_outcome?: string | null
          confidence: number
          created_at?: string
          id?: string
          inbound_message_id: string
          model: string
          org_id: string
          outcome: string
          property_id: string
          rejected_at?: string | null
          rejected_by?: string | null
        }
        Update: {
          accepted_at?: string | null
          accepted_by?: string | null
          applied_outcome?: string | null
          confidence?: number
          created_at?: string
          id?: string
          inbound_message_id?: string
          model?: string
          org_id?: string
          outcome?: string
          property_id?: string
          rejected_at?: string | null
          rejected_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "luna_suggestions_inbound_message_id_fkey"
            columns: ["inbound_message_id"]
            isOneToOne: true
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "luna_suggestions_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      lead_events: {
        Row: {
          actor_id: string | null
          actor_type: string
          created_at: string
          event_type: string
          id: string
          org_id: string
          payload: Json
          property_id: string
          source_id: string | null
          source_type: string | null
        }
        Insert: {
          actor_id?: string | null
          actor_type: string
          created_at?: string
          event_type: string
          id?: string
          org_id: string
          payload?: Json
          property_id: string
          source_id?: string | null
          source_type?: string | null
        }
        Update: {
          actor_id?: string | null
          actor_type?: string
          created_at?: string
          event_type?: string
          id?: string
          org_id?: string
          payload?: Json
          property_id?: string
          source_id?: string | null
          source_type?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "lead_events_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lead_events_property_org_fkey"
            columns: ["property_id", "org_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id", "org_id"]
          },
        ]
      }
      lead_notes: {
        Row: {
          author_user_id: string | null
          body: string
          created_at: string
          id: string
          idempotency_key: string | null
          org_id: string
          property_id: string
        }
        Insert: {
          author_user_id?: string | null
          body: string
          created_at?: string
          id?: string
          idempotency_key?: string | null
          org_id: string
          property_id: string
        }
        Update: {
          author_user_id?: string | null
          body?: string
          created_at?: string
          id?: string
          idempotency_key?: string | null
          org_id?: string
          property_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "lead_notes_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lead_notes_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      lists: {
        Row: {
          archived_at: string | null
          color: string | null
          created_at: string
          created_by: string | null
          description: string | null
          id: string
          name: string
          org_id: string
          system_managed: boolean
        }
        Insert: {
          archived_at?: string | null
          color?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          name: string
          org_id?: string
          system_managed?: boolean
        }
        Update: {
          archived_at?: string | null
          color?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          name?: string
          org_id?: string
          system_managed?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "lists_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      memberships: {
        Row: {
          access_expires_at: string | null
          access_status: string
          acquisitions_enabled: boolean
          created_at: string
          deletion_operation_id: string | null
          deletion_prepared_at: string | null
          hugo_config: Json
          id: string
          my_leads_revision: number
          org_id: string
          role: string
          user_id: string
        }
        Insert: {
          access_expires_at?: string | null
          access_status?: string
          acquisitions_enabled?: boolean
          created_at?: string
          deletion_operation_id?: string | null
          deletion_prepared_at?: string | null
          hugo_config?: Json
          id?: string
          my_leads_revision?: number
          org_id: string
          role?: string
          user_id: string
        }
        Update: {
          access_expires_at?: string | null
          access_status?: string
          acquisitions_enabled?: boolean
          created_at?: string
          deletion_operation_id?: string | null
          deletion_prepared_at?: string | null
          hugo_config?: Json
          id?: string
          my_leads_revision?: number
          org_id?: string
          role?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "memberships_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      messages: {
        Row: {
          fts: unknown
          attributed_outbound_message_id: string | null
          body: string
          campaign_id: string | null
          channel: string
          contact_id: string | null
          conversation_id: string | null
          created_at: string
          delivered_at: string | null
          direction: string
          dismissed_at: string | null
          error_message: string | null
          external_id: string | null
          failed_at: string | null
          from_address: string | null
          id: string
          inbound_intent_id: string | null
          idempotency_key: string | null
          metadata: Json | null
          org_id: string
          property_id: string | null
          provider: string | null
          read_at: string | null
          scheduled_for: string | null
          sent_at: string | null
          status: string
          subject: string | null
          to_address: string | null
        }
        Insert: {
          fts?: unknown
          attributed_outbound_message_id?: string | null
          body: string
          campaign_id?: string | null
          channel: string
          contact_id?: string | null
          conversation_id?: string | null
          created_at?: string
          delivered_at?: string | null
          direction: string
          dismissed_at?: string | null
          error_message?: string | null
          external_id?: string | null
          failed_at?: string | null
          from_address?: string | null
          id?: string
          inbound_intent_id?: string | null
          idempotency_key?: string | null
          metadata?: Json | null
          org_id?: string
          property_id?: string | null
          provider?: string | null
          read_at?: string | null
          scheduled_for?: string | null
          sent_at?: string | null
          status?: string
          subject?: string | null
          to_address?: string | null
        }
        Update: {
          fts?: unknown
          attributed_outbound_message_id?: string | null
          body?: string
          campaign_id?: string | null
          channel?: string
          contact_id?: string | null
          conversation_id?: string | null
          created_at?: string
          delivered_at?: string | null
          direction?: string
          dismissed_at?: string | null
          error_message?: string | null
          external_id?: string | null
          failed_at?: string | null
          from_address?: string | null
          id?: string
          inbound_intent_id?: string | null
          idempotency_key?: string | null
          metadata?: Json | null
          org_id?: string
          property_id?: string | null
          provider?: string | null
          read_at?: string | null
          scheduled_for?: string | null
          sent_at?: string | null
          status?: string
          subject?: string | null
          to_address?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "messages_attributed_outbound_message_id_fkey"
            columns: ["attributed_outbound_message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_inbound_intent_id_fkey"
            columns: ["inbound_intent_id"]
            isOneToOne: false
            referencedRelation: "sms_inbound_intents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      dashboard_snapshots: {
        Row: {
          captured_at: string
          payload: Json
          snapshot_key: string
        }
        Insert: {
          captured_at: string
          payload: Json
          snapshot_key: string
        }
        Update: {
          captured_at?: string
          payload?: Json
          snapshot_key?: string
        }
        Relationships: []
      }
      metric_snapshots: {
        Row: {
          captured_at: string
          captured_on: string
          denominator: number
          id: string
          metric_key: string
          numerator: number
        }
        Insert: {
          captured_at?: string
          captured_on?: string
          denominator: number
          id?: string
          metric_key: string
          numerator: number
        }
        Update: {
          captured_at?: string
          captured_on?: string
          denominator?: number
          id?: string
          metric_key?: string
          numerator?: number
        }
        Relationships: []
      }
      sms_phone_suppressions: {
        Row: {
          channel: string
          created_at: string
          first_contact_id: string | null
          id: string
          org_id: string
          phone_e164: string
          provider: string | null
          source: string
          source_detail: Json | null
          suppressed_at: string
          updated_at: string
        }
        Insert: {
          channel?: string
          created_at?: string
          first_contact_id?: string | null
          id?: string
          org_id: string
          phone_e164: string
          provider?: string | null
          source: string
          source_detail?: Json | null
          suppressed_at?: string
          updated_at?: string
        }
        Update: {
          channel?: string
          created_at?: string
          first_contact_id?: string | null
          id?: string
          org_id?: string
          phone_e164?: string
          provider?: string | null
          source?: string
          source_detail?: Json | null
          suppressed_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "sms_phone_suppressions_first_contact_id_fkey"
            columns: ["first_contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sms_phone_suppressions_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      norma_recording_lookup_control: {
        Row: { singleton: boolean; enabled: boolean; denied_at: string | null; awaiting_result: boolean; lease_id: string | null; lease_until: string | null }
        Insert: { singleton?: boolean; enabled?: boolean; denied_at?: string | null; awaiting_result?: boolean; lease_id?: string | null; lease_until?: string | null }
        Update: { enabled?: boolean; denied_at?: string | null; awaiting_result?: boolean; lease_id?: string | null; lease_until?: string | null }
        Relationships: []
      }
      norma_attempt_recordings: {
        Row: { request_id: string; attempt: number; provider_call_id: string; state: string; lookup_attempts: number; next_lookup_at: string; last_checked_at: string | null; updated_at: string }
        Insert: { request_id: string; attempt: number; provider_call_id: string; state?: string; lookup_attempts?: number; next_lookup_at?: string; last_checked_at?: string | null; updated_at?: string }
        Update: { state?: string; lookup_attempts?: number; next_lookup_at?: string; last_checked_at?: string | null; updated_at?: string }
        Relationships: []
      }
      norma_call_requests: {
        Row: { id: string; org_id: string; property_id: string; contact_id: string | null; phone_e164: string; requested_by: string | null; rep_context: string | null; callback_assignee_id: string; status: string; idempotency_key: string; bland_call_id: string | null; outcome: string | null; callback_requested_for: string | null; callback_timezone: string | null; callback_raw: string | null; qualification: Json; summary: string | null; dispatch_error: string | null; dispatch_started_at: string | null; dispatched_at: string | null; completed_at: string | null; created_at: string; updated_at: string; next_check_at: string; attempt: number; first_bland_call_id: string | null; first_attempt_outcome: string | null; first_attempt_at: string | null; precall_sms_status: string | null; reviewed_by: string | null; reviewed_at: string | null }
        Insert: { id?: string; org_id: string; property_id: string; contact_id?: string | null; phone_e164: string; requested_by?: string | null; rep_context?: string | null; callback_assignee_id: string; status?: string; idempotency_key?: string; bland_call_id?: string | null; outcome?: string | null; callback_requested_for?: string | null; callback_timezone?: string | null; callback_raw?: string | null; qualification?: Json; summary?: string | null; dispatch_error?: string | null; dispatch_started_at?: string | null; dispatched_at?: string | null; completed_at?: string | null; created_at?: string; updated_at?: string; next_check_at?: string; attempt?: number; first_bland_call_id?: string | null; first_attempt_outcome?: string | null; first_attempt_at?: string | null; precall_sms_status?: string | null; reviewed_by?: string | null; reviewed_at?: string | null }
        Update: { id?: string; org_id?: string; property_id?: string; contact_id?: string | null; phone_e164?: string; requested_by?: string | null; rep_context?: string | null; callback_assignee_id?: string; status?: string; idempotency_key?: string; bland_call_id?: string | null; outcome?: string | null; callback_requested_for?: string | null; callback_timezone?: string | null; callback_raw?: string | null; qualification?: Json; summary?: string | null; dispatch_error?: string | null; dispatch_started_at?: string | null; dispatched_at?: string | null; completed_at?: string | null; created_at?: string; updated_at?: string; next_check_at?: string; attempt?: number; first_bland_call_id?: string | null; first_attempt_outcome?: string | null; first_attempt_at?: string | null; precall_sms_status?: string | null; reviewed_by?: string | null; reviewed_at?: string | null }
        Relationships: []
      }
      norma_enrollment_pauses: {
        Row: { request_id: string; enrollment_id: string; created_at: string; released_at: string | null; release_result: string | null }
        Insert: { request_id: string; enrollment_id: string; created_at?: string; released_at?: string | null; release_result?: string | null }
        Update: { request_id?: string; enrollment_id?: string; created_at?: string; released_at?: string | null; release_result?: string | null }
        Relationships: []
      }
      norma_notifications: {
        Row: { id: string; request_id: string; kind: string; status: string; attempts: number; next_attempt_at: string; slack_ts: string | null; last_error: string | null; created_at: string; updated_at: string }
        Insert: { id?: string; request_id: string; kind?: string; status?: string; attempts?: number; next_attempt_at?: string; slack_ts?: string | null; last_error?: string | null; created_at?: string; updated_at?: string }
        Update: { id?: string; request_id?: string; kind?: string; status?: string; attempts?: number; next_attempt_at?: string; slack_ts?: string | null; last_error?: string | null; created_at?: string; updated_at?: string }
        Relationships: []
      }
      notifications: {
        Row: {
          body: string | null
          created_at: string
          entity_id: string
          entity_type: string
          event_type: string
          id: string
          org_id: string
          read_at: string | null
          title: string
          user_id: string
        }
        Insert: {
          body?: string | null
          created_at?: string
          entity_id: string
          entity_type: string
          event_type: string
          id?: string
          org_id: string
          read_at?: string | null
          title: string
          user_id: string
        }
        Update: {
          body?: string | null
          created_at?: string
          entity_id?: string
          entity_type?: string
          event_type?: string
          id?: string
          org_id?: string
          read_at?: string | null
          title?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notifications_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      organizations: {
        Row: {
          created_at: string
          id: string
          name: string
          sendillo_brand_name: string | null
        }
        Insert: {
          created_at?: string
          id?: string
          name: string
          sendillo_brand_name?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          sendillo_brand_name?: string | null
        }
        Relationships: []
      }
      pipeline_run_steps: {
        Row: {
          created_at: string
          detail: Json
          id: string
          kind: string
          name: string
          org_id: string
          result: string
          run_id: string
          seq: number
        }
        Insert: {
          created_at?: string
          detail?: Json
          id?: string
          kind: string
          name: string
          org_id: string
          result: string
          run_id: string
          seq: number
        }
        Update: {
          created_at?: string
          detail?: Json
          id?: string
          kind?: string
          name?: string
          org_id?: string
          result?: string
          run_id?: string
          seq?: number
        }
        Relationships: [
          {
            foreignKeyName: "pipeline_run_steps_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pipeline_run_steps_run_id_fkey"
            columns: ["run_id"]
            isOneToOne: false
            referencedRelation: "pipeline_runs"
            referencedColumns: ["id"]
          },
        ]
      }
      pipeline_runs: {
        Row: {
          classification_run_id: string | null
          claim_id: string | null
          completed_at: string | null
          contact_id: string | null
          conversation_id: string | null
          created_at: string
          final_outcome: string | null
          id: string
          inbound_message_id: string
          inbound_preview: string | null
          mode: string
          org_id: string
          outbound_message_id: string | null
          property_id: string | null
          reason: string | null
          started_at: string
          status: string
        }
        Insert: {
          classification_run_id?: string | null
          claim_id?: string | null
          completed_at?: string | null
          contact_id?: string | null
          conversation_id?: string | null
          created_at?: string
          final_outcome?: string | null
          id?: string
          inbound_message_id: string
          inbound_preview?: string | null
          mode?: string
          org_id: string
          outbound_message_id?: string | null
          property_id?: string | null
          reason?: string | null
          started_at?: string
          status?: string
        }
        Update: {
          classification_run_id?: string | null
          claim_id?: string | null
          completed_at?: string | null
          contact_id?: string | null
          conversation_id?: string | null
          created_at?: string
          final_outcome?: string | null
          id?: string
          inbound_message_id?: string
          inbound_preview?: string | null
          mode?: string
          org_id?: string
          outbound_message_id?: string | null
          property_id?: string | null
          reason?: string | null
          started_at?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "pipeline_runs_inbound_message_id_fkey"
            columns: ["inbound_message_id"]
            isOneToOne: true
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pipeline_runs_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      properties: {
        Row: {
          search_text: string | null
          absentee_flag: boolean | null
          address: string
          address_normalized: string | null
          agent_contact_id: string | null
          ai_responder_disabled: boolean
          apn: string | null
          apn_normalized: string | null
          arv: number | null
          assigned_user_id: string | null
          attom_id: string | null
          baths: number | null
          beds: number | null
          cass_raw_response: Json | null
          cass_status: string
          cass_verified_at: string | null
          city: string | null
          county_id: string | null
          created_at: string
          deleted_at: string | null
          // Hand-inserted 2026-09-21 for migration
          // 20261008140800_jev_decision_context_revision.sql.
          decision_context_revision: number
          distress_flags: string[]
          equity_estimate: number | null
          equity_pct: number | null
          fips_code: string | null
          follow_up_at: string | null
          homeowner_contact_id: string | null
          id: string
          is_dnc_locked: boolean
          last_person_takeover_at: string | null
          is_training: boolean
          is_residential: boolean | null
          is_seasonal: boolean | null
          is_vacant: boolean | null
          last_ai_escalation_at: string | null
          last_ai_escalation_reason: string | null
          lat: number | null
          listing_price: number | null
          lon: number | null
          market: string | null
          mls_number: string | null
          mortgage_balance: number | null
          motivation_level: string | null
          ncoa_verified_at: string | null
          needs_human_attention: boolean
          notes: string | null
          org_id: string
          outreach_dispo: string | null
          has_inbound_message: boolean
          has_outbound_message: boolean
          has_unread_inbound: boolean
          has_open_tasks: boolean
          filter_list_ids: string[]
          filter_tag_ids: string[]
          filter_list_count: number
          owner_moved_at: string | null
          qualified_at: string | null
          qualified_by: string | null
          regrid_id: string | null
          repair_estimate: number | null
          skip_trace_disabled: boolean
          source: string | null
          source_import_id: string | null
          source_imported_at: string | null
          sqft: number | null
          state: string
          status: string
          updated_at: string
          vacant_since: string | null
          year_built: number | null
          zip: string | null
          zpid: string | null
        }
        Insert: {
          search_text?: string | null
          absentee_flag?: boolean | null
          address: string
          address_normalized?: string | null
          agent_contact_id?: string | null
          ai_responder_disabled?: boolean
          apn?: string | null
          apn_normalized?: string | null
          arv?: number | null
          assigned_user_id?: string | null
          attom_id?: string | null
          baths?: number | null
          beds?: number | null
          cass_raw_response?: Json | null
          cass_status?: string
          cass_verified_at?: string | null
          city?: string | null
          county_id?: string | null
          created_at?: string
          deleted_at?: string | null
          decision_context_revision?: number
          distress_flags?: string[]
          equity_estimate?: number | null
          equity_pct?: number | null
          fips_code?: string | null
          follow_up_at?: string | null
          homeowner_contact_id?: string | null
          id?: string
          is_dnc_locked?: boolean
          last_person_takeover_at?: string | null
          is_training?: boolean
          is_residential?: boolean | null
          is_seasonal?: boolean | null
          is_vacant?: boolean | null
          last_ai_escalation_at?: string | null
          last_ai_escalation_reason?: string | null
          lat?: number | null
          listing_price?: number | null
          lon?: number | null
          market?: string | null
          mls_number?: string | null
          mortgage_balance?: number | null
          motivation_level?: string | null
          ncoa_verified_at?: string | null
          needs_human_attention?: boolean
          notes?: string | null
          org_id?: string
          outreach_dispo?: string | null
          has_inbound_message?: boolean
          has_outbound_message?: boolean
          has_unread_inbound?: boolean
          has_open_tasks?: boolean
          filter_list_ids?: string[]
          filter_tag_ids?: string[]
          filter_list_count?: number
          owner_moved_at?: string | null
          qualified_at?: string | null
          qualified_by?: string | null
          regrid_id?: string | null
          repair_estimate?: number | null
          skip_trace_disabled?: boolean
          source?: string | null
          source_import_id?: string | null
          source_imported_at?: string | null
          sqft?: number | null
          state: string
          status?: string
          updated_at?: string
          vacant_since?: string | null
          year_built?: number | null
          zip?: string | null
          zpid?: string | null
        }
        Update: {
          search_text?: string | null
          absentee_flag?: boolean | null
          address?: string
          address_normalized?: string | null
          agent_contact_id?: string | null
          ai_responder_disabled?: boolean
          apn?: string | null
          apn_normalized?: string | null
          arv?: number | null
          assigned_user_id?: string | null
          attom_id?: string | null
          baths?: number | null
          beds?: number | null
          cass_raw_response?: Json | null
          cass_status?: string
          cass_verified_at?: string | null
          city?: string | null
          county_id?: string | null
          created_at?: string
          deleted_at?: string | null
          decision_context_revision?: number
          distress_flags?: string[]
          equity_estimate?: number | null
          equity_pct?: number | null
          fips_code?: string | null
          follow_up_at?: string | null
          homeowner_contact_id?: string | null
          id?: string
          is_dnc_locked?: boolean
          last_person_takeover_at?: string | null
          is_training?: boolean
          is_residential?: boolean | null
          is_seasonal?: boolean | null
          is_vacant?: boolean | null
          last_ai_escalation_at?: string | null
          last_ai_escalation_reason?: string | null
          lat?: number | null
          listing_price?: number | null
          lon?: number | null
          market?: string | null
          mls_number?: string | null
          mortgage_balance?: number | null
          motivation_level?: string | null
          ncoa_verified_at?: string | null
          needs_human_attention?: boolean
          notes?: string | null
          org_id?: string
          outreach_dispo?: string | null
          has_inbound_message?: boolean
          has_outbound_message?: boolean
          has_unread_inbound?: boolean
          has_open_tasks?: boolean
          filter_list_ids?: string[]
          filter_tag_ids?: string[]
          filter_list_count?: number
          owner_moved_at?: string | null
          qualified_at?: string | null
          qualified_by?: string | null
          regrid_id?: string | null
          repair_estimate?: number | null
          skip_trace_disabled?: boolean
          source?: string | null
          source_import_id?: string | null
          source_imported_at?: string | null
          sqft?: number | null
          state?: string
          status?: string
          updated_at?: string
          vacant_since?: string | null
          year_built?: number | null
          zip?: string | null
          zpid?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "properties_agent_contact_id_fkey"
            columns: ["agent_contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "properties_county_id_fkey"
            columns: ["county_id"]
            isOneToOne: false
            referencedRelation: "counties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "properties_homeowner_contact_id_fkey"
            columns: ["homeowner_contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "properties_source_import_org_fkey"
            columns: ["source_import_id", "org_id"]
            isOneToOne: false
            referencedRelation: "csv_imports"
            referencedColumns: ["id", "org_id"]
          },
          {
            foreignKeyName: "properties_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      property_contacts: {
        Row: {
          property_id: string
          contact_id: string
          org_id: string
          relationship: string
          source_identity: string
          source_position: number
          source_attributes: Json
          created_at: string
          updated_at: string
        }
        Insert: {
          property_id: string
          contact_id: string
          org_id: string
          relationship?: string
          source_identity: string
          source_position: number
          source_attributes?: Json
          created_at?: string
          updated_at?: string
        }
        Update: {
          property_id?: string
          contact_id?: string
          org_id?: string
          relationship?: string
          source_identity?: string
          source_position?: number
          source_attributes?: Json
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "property_contacts_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "property_contacts_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "property_contacts_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      property_lists: {
        Row: {
          first_added_at: string
          id: string
          last_added_at: string
          last_added_by: string | null
          last_source_import_id: string | null
          list_id: string
          org_id: string
          property_id: string
        }
        Insert: {
          first_added_at?: string
          id?: string
          last_added_at?: string
          last_added_by?: string | null
          last_source_import_id?: string | null
          list_id: string
          org_id?: string
          property_id: string
        }
        Update: {
          first_added_at?: string
          id?: string
          last_added_at?: string
          last_added_by?: string | null
          last_source_import_id?: string | null
          list_id?: string
          org_id?: string
          property_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "property_lists_last_source_import_id_fkey"
            columns: ["last_source_import_id"]
            isOneToOne: false
            referencedRelation: "csv_imports"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "property_lists_list_id_fkey"
            columns: ["list_id"]
            isOneToOne: false
            referencedRelation: "lists"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "property_lists_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "property_lists_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      property_merges: {
        Row: {
          id: string
          keeper_id: string
          loser_id: string
          loser_snapshot: Json
          merged_at: string
          merged_by: string | null
          org_id: string
        }
        Insert: {
          id?: string
          keeper_id: string
          loser_id: string
          loser_snapshot: Json
          merged_at?: string
          merged_by?: string | null
          org_id?: string
        }
        Update: {
          id?: string
          keeper_id?: string
          loser_id?: string
          loser_snapshot?: Json
          merged_at?: string
          merged_by?: string | null
          org_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "property_merges_keeper_id_fkey"
            columns: ["keeper_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "property_merges_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      property_tags: {
        Row: {
          applied_at: string
          applied_by: string | null
          id: string
          org_id: string
          property_id: string
          source: string
          tag_id: string
        }
        Insert: {
          applied_at?: string
          applied_by?: string | null
          id?: string
          org_id?: string
          property_id: string
          source?: string
          tag_id: string
        }
        Update: {
          applied_at?: string
          applied_by?: string | null
          id?: string
          org_id?: string
          property_id?: string
          source?: string
          tag_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "property_tags_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "property_tags_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "property_tags_tag_id_fkey"
            columns: ["tag_id"]
            isOneToOne: false
            referencedRelation: "tags"
            referencedColumns: ["id"]
          },
        ]
      }
      provider_campaigns: {
        Row: {
          brand: string | null
          created_at: string
          external_id: string
          id: string
          last_synced_at: string
          name: string | null
          org_id: string
          provider: string
          provider_status: string | null
          raw: Json | null
          status: string
          updated_at: string
          use_case: string | null
        }
        Insert: {
          brand?: string | null
          created_at?: string
          external_id: string
          id?: string
          last_synced_at?: string
          name?: string | null
          org_id: string
          provider: string
          provider_status?: string | null
          raw?: Json | null
          status?: string
          updated_at?: string
          use_case?: string | null
        }
        Update: {
          brand?: string | null
          created_at?: string
          external_id?: string
          id?: string
          last_synced_at?: string
          name?: string | null
          org_id?: string
          provider?: string
          provider_status?: string | null
          raw?: Json | null
          status?: string
          updated_at?: string
          use_case?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "provider_campaigns_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      provider_sender_numbers: {
        Row: {
          attached_brand: string | null
          attached_campaign: string | null
          created_at: string
          id: string
          last_synced_at: string
          messaging_status: string | null
          org_id: string
          phone_e164: string
          provider: string
          provider_number_id: string | null
          raw: Json | null
          status: string
          updated_at: string
        }
        Insert: {
          attached_brand?: string | null
          attached_campaign?: string | null
          created_at?: string
          id?: string
          last_synced_at?: string
          messaging_status?: string | null
          org_id: string
          phone_e164: string
          provider: string
          provider_number_id?: string | null
          raw?: Json | null
          status?: string
          updated_at?: string
        }
        Update: {
          attached_brand?: string | null
          attached_campaign?: string | null
          created_at?: string
          id?: string
          last_synced_at?: string
          messaging_status?: string | null
          org_id?: string
          phone_e164?: string
          provider?: string
          provider_number_id?: string | null
          raw?: Json | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "provider_sender_numbers_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      saved_filters: {
        Row: {
          created_at: string
          filters_json: Json
          id: string
          is_base: boolean
          last_count: number | null
          last_run_at: string | null
          name: string
          org_id: string
          starred: boolean
          updated_at: string
          user_id: string | null
        }
        Insert: {
          created_at?: string
          filters_json: Json
          id?: string
          is_base?: boolean
          last_count?: number | null
          last_run_at?: string | null
          name: string
          org_id: string
          starred?: boolean
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          created_at?: string
          filters_json?: Json
          id?: string
          is_base?: boolean
          last_count?: number | null
          last_run_at?: string | null
          name?: string
          org_id?: string
          starred?: boolean
          updated_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "saved_filters_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      sequence_enrollments: {
        Row: {
          completed_at: string | null
          contact_id: string | null
          current_step_index: number
          enrolled_at: string
          auto_enrolled_route: string | null
          enrolled_by_user_id: string | null
          first_send_not_before: string | null
          hot_fence_message_id: string | null
          id: string
          next_run_at: string | null
          org_id: string
          pause_reason: string | null
          property_id: string
          sequence_id: string
          status: string
          updated_at: string
        }
        Insert: {
          completed_at?: string | null
          contact_id?: string | null
          current_step_index?: number
          enrolled_at?: string
          auto_enrolled_route?: string | null
          enrolled_by_user_id?: string | null
          first_send_not_before?: string | null
          hot_fence_message_id?: string | null
          id?: string
          next_run_at?: string | null
          org_id: string
          pause_reason?: string | null
          property_id: string
          sequence_id: string
          status?: string
          updated_at?: string
        }
        Update: {
          completed_at?: string | null
          contact_id?: string | null
          current_step_index?: number
          enrolled_at?: string
          auto_enrolled_route?: string | null
          enrolled_by_user_id?: string | null
          first_send_not_before?: string | null
          hot_fence_message_id?: string | null
          id?: string
          next_run_at?: string | null
          org_id?: string
          pause_reason?: string | null
          property_id?: string
          sequence_id?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "sequence_enrollments_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sequence_enrollments_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sequence_enrollments_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sequence_enrollments_sequence_id_fkey"
            columns: ["sequence_id"]
            isOneToOne: false
            referencedRelation: "sequences"
            referencedColumns: ["id"]
          },
        ]
      }
      sequence_step_runs: {
        Row: {
          attempt_count: number
          attempt_outcome: string
          attempt_started_at: string | null
          claim_active: boolean
          created_at: string
          enrollment_id: string
          failure_reason: string | null
          recovery_action: string | null
          recovery_actor_user_id: string | null
          recovery_evidence: string | null
          id: string
          message_id: string | null
          run_at: string | null
          scheduled_for: string
          skipped_reason: string | null
          step_id: string
        }
        Insert: {
          attempt_count?: number
          attempt_outcome?: string
          attempt_started_at?: string | null
          claim_active?: boolean
          created_at?: string
          enrollment_id: string
          failure_reason?: string | null
          recovery_action?: string | null
          recovery_actor_user_id?: string | null
          recovery_evidence?: string | null
          id?: string
          message_id?: string | null
          run_at?: string | null
          scheduled_for: string
          skipped_reason?: string | null
          step_id: string
        }
        Update: {
          attempt_count?: number
          attempt_outcome?: string
          attempt_started_at?: string | null
          claim_active?: boolean
          created_at?: string
          enrollment_id?: string
          failure_reason?: string | null
          recovery_action?: string | null
          recovery_actor_user_id?: string | null
          recovery_evidence?: string | null
          id?: string
          message_id?: string | null
          run_at?: string | null
          scheduled_for?: string
          skipped_reason?: string | null
          step_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "sequence_step_runs_enrollment_id_fkey"
            columns: ["enrollment_id"]
            isOneToOne: false
            referencedRelation: "sequence_enrollments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sequence_step_runs_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sequence_step_runs_step_id_fkey"
            columns: ["step_id"]
            isOneToOne: false
            referencedRelation: "sequence_steps"
            referencedColumns: ["id"]
          },
        ]
      }
      sequence_steps: {
        Row: {
          action_type: string
          created_at: string
          delay_after_previous_minutes: number
          id: string
          sequence_id: string
          step_index: number
          target_status: string | null
          template_body: string | null
          template_category: string | null
          template_id: string | null
          vm_media_id: string | null
          vm_phone_line_id: string | null
          vm_template_category: string | null
          vm_tts_body: string | null
          vm_voice_id: string | null
        }
        Insert: {
          action_type: string
          created_at?: string
          delay_after_previous_minutes?: number
          id?: string
          sequence_id: string
          step_index: number
          target_status?: string | null
          template_body?: string | null
          template_category?: string | null
          template_id?: string | null
          vm_media_id?: string | null
          vm_phone_line_id?: string | null
          vm_template_category?: string | null
          vm_tts_body?: string | null
          vm_voice_id?: string | null
        }
        Update: {
          action_type?: string
          created_at?: string
          delay_after_previous_minutes?: number
          id?: string
          sequence_id?: string
          step_index?: number
          target_status?: string | null
          template_body?: string | null
          template_category?: string | null
          template_id?: string | null
          vm_media_id?: string | null
          vm_phone_line_id?: string | null
          vm_template_category?: string | null
          vm_tts_body?: string | null
          vm_voice_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "sequence_steps_sequence_id_fkey"
            columns: ["sequence_id"]
            isOneToOne: false
            referencedRelation: "sequences"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sequence_steps_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "sms_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      sequences: {
        Row: {
          active: boolean
          append_opt_out: boolean
          archived_at: string | null
          audience_type: string
          created_at: string
          created_by: string | null
          description: string | null
          id: string
          name: string
          org_id: string
          trigger: string
          updated_at: string
        }
        Insert: {
          active?: boolean
          append_opt_out?: boolean
          archived_at?: string | null
          audience_type?: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          name: string
          org_id: string
          trigger?: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          append_opt_out?: boolean
          archived_at?: string | null
          audience_type?: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          name?: string
          org_id?: string
          trigger?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "sequences_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      skip_trace_cache: {
        Row: {
          address_normalized: string
          cost_credits: number
          created_at: string
          id: string
          match_count: number
          org_id: string
          provider: string
          result: Json
        }
        Insert: {
          address_normalized: string
          cost_credits?: number
          created_at?: string
          id?: string
          match_count?: number
          org_id: string
          provider: string
          result: Json
        }
        Update: {
          address_normalized?: string
          cost_credits?: number
          created_at?: string
          id?: string
          match_count?: number
          org_id?: string
          provider?: string
          result?: Json
        }
        Relationships: []
      }
      // Hand-inserted 2026-10-08 for migration
      // 20261008310000_auto_reply_templates.sql (Messages v2 Phase 4).
      auto_reply_templates: {
        Row: {
          active: boolean
          created_at: string
          created_by: string | null
          id: string
          org_id: string
          outcome: string
          priority: number
          reply_intent: string | null
          template_id: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          active?: boolean
          created_at?: string
          created_by?: string | null
          id?: string
          org_id: string
          outcome: string
          priority?: number
          reply_intent?: string | null
          template_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          active?: boolean
          created_at?: string
          created_by?: string | null
          id?: string
          org_id?: string
          outcome?: string
          priority?: number
          reply_intent?: string | null
          template_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "auto_reply_templates_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "sms_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      sms_sender_assignments: {
        Row: {
          assigned_at: string
          org_id: string
          provider: string
          seller_phone_e164: string
          sender_phone_e164: string
          source: string
          source_campaign_id: string | null
          source_message_id: string | null
        }
        Insert: {
          assigned_at?: string
          org_id: string
          provider: string
          seller_phone_e164: string
          sender_phone_e164: string
          source: string
          source_campaign_id?: string | null
          source_message_id?: string | null
        }
        Update: {
          assigned_at?: string
          org_id?: string
          provider?: string
          seller_phone_e164?: string
          sender_phone_e164?: string
          source?: string
          source_campaign_id?: string | null
          source_message_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "sms_sender_assignments_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sms_sender_assignments_source_campaign_id_fkey"
            columns: ["source_campaign_id"]
            isOneToOne: false
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
        ]
      }
      sms_sender_settings: {
        Row: {
          admission_paused_at: string | null
          allocation_enabled: boolean
          default_sender_phone: string | null
          org_id: string
          pinning_enabled: boolean
          pinning_enabled_at: string | null
          updated_at: string
        }
        Insert: {
          admission_paused_at?: string | null
          allocation_enabled?: boolean
          default_sender_phone?: string | null
          org_id: string
          pinning_enabled?: boolean
          pinning_enabled_at?: string | null
          updated_at?: string
        }
        Update: {
          admission_paused_at?: string | null
          allocation_enabled?: boolean
          default_sender_phone?: string | null
          org_id?: string
          pinning_enabled?: boolean
          pinning_enabled_at?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "sms_sender_settings_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: true
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      sms_template_approval_events: {
        Row: {
          action: string
          actor: string | null
          content: string
          created_at: string
          id: string
          org_id: string
          template_id: string | null
        }
        Insert: {
          action: string
          actor?: string | null
          content: string
          created_at?: string
          id?: string
          org_id: string
          template_id: string | null
        }
        Update: {
          action?: string
          actor?: string | null
          content?: string
          created_at?: string
          id?: string
          org_id?: string
          template_id?: string | null
        }
        Relationships: []
      }
      sms_templates: {
        Row: {
          approved_at: string | null
          approved_by: string | null
          approved_content: string | null
          approved_for_auto_send: boolean
          category: string
          content: string
          created_at: string
          created_by: string | null
          deleted_at: string | null
          id: string
          name: string
          org_id: string
          system_managed: boolean
          updated_at: string
        }
        Insert: {
          approved_at?: string | null
          approved_by?: string | null
          approved_content?: string | null
          approved_for_auto_send?: boolean
          category?: string
          content: string
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          id?: string
          name: string
          org_id: string
          system_managed?: boolean
          updated_at?: string
        }
        Update: {
          approved_at?: string | null
          approved_by?: string | null
          approved_content?: string | null
          approved_for_auto_send?: boolean
          category?: string
          content?: string
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          id?: string
          name?: string
          org_id?: string
          system_managed?: boolean
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "sms_templates_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      tags: {
        Row: {
          auto_apply_rule: Json | null
          category: string
          color: string | null
          created_at: string
          id: string
          name: string
          org_id: string
          system_managed: boolean
        }
        Insert: {
          auto_apply_rule?: Json | null
          category?: string
          color?: string | null
          created_at?: string
          id?: string
          name: string
          org_id?: string
          system_managed?: boolean
        }
        Update: {
          auto_apply_rule?: Json | null
          category?: string
          color?: string | null
          created_at?: string
          id?: string
          name?: string
          org_id?: string
          system_managed?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "tags_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      sms_inbound_deliveries: {
        Row: {
          classification: string
          created_at: string
          id: string
          intent_id: string | null
          org_id: string
          payload_sha256: string
          provider: string
          provider_message_id: string
          received_at: string
          webhook_event_id: string | null
        }
        Insert: {
          classification: string
          created_at?: string
          id?: string
          intent_id?: string | null
          org_id: string
          payload_sha256: string
          provider: string
          provider_message_id: string
          received_at: string
          webhook_event_id?: string | null
        }
        Update: {
          classification?: string
          created_at?: string
          id?: string
          intent_id?: string | null
          org_id?: string
          payload_sha256?: string
          provider?: string
          provider_message_id?: string
          received_at?: string
          webhook_event_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "sms_inbound_deliveries_intent_id_fkey"
            columns: ["intent_id"]
            isOneToOne: false
            referencedRelation: "sms_inbound_intents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sms_inbound_deliveries_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sms_inbound_deliveries_webhook_event_id_fkey"
            columns: ["webhook_event_id"]
            isOneToOne: false
            referencedRelation: "webhook_events"
            referencedColumns: ["id"]
          },
        ]
      }
      sms_inbound_intents: {
        Row: {
          body_fingerprint: string
          canonical_message_id: string | null
          contact_id: string | null
          conversation_id: string | null
          created_at: string
          dedupe_range: string
          dedupe_scope_hash: string
          duplicate_count: number
          fingerprint_version: number
          first_provider_message_id: string
          from_address: string
          id: string
          last_provider_message_id: string
          org_id: string
          property_id: string | null
          provider: string
          received_at: string
          routing_resolution: string | null
          status: string
          to_address: string
          updated_at: string
        }
        Insert: {
          body_fingerprint: string
          canonical_message_id?: string | null
          contact_id?: string | null
          conversation_id?: string | null
          created_at?: string
          dedupe_range: string
          dedupe_scope_hash: string
          duplicate_count?: number
          fingerprint_version?: number
          first_provider_message_id: string
          from_address: string
          id?: string
          last_provider_message_id: string
          org_id: string
          property_id?: string | null
          provider: string
          received_at: string
          routing_resolution?: string | null
          status?: string
          to_address: string
          updated_at?: string
        }
        Update: {
          body_fingerprint?: string
          canonical_message_id?: string | null
          contact_id?: string | null
          conversation_id?: string | null
          created_at?: string
          dedupe_range?: string
          dedupe_scope_hash?: string
          duplicate_count?: number
          fingerprint_version?: number
          first_provider_message_id?: string
          from_address?: string
          id?: string
          last_provider_message_id?: string
          org_id?: string
          property_id?: string | null
          provider?: string
          received_at?: string
          routing_resolution?: string | null
          status?: string
          to_address?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "sms_inbound_intents_canonical_message_fkey"
            columns: ["canonical_message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sms_inbound_intents_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sms_inbound_intents_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sms_inbound_intents_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      task_calendar_mutations: {
        Row: {
          attempts: number
          calendar_chain_id: string
          client_event_id: string | null
          created_at: string
          event_id: string | null
          expected_generation: number
          id: string
          last_error: string | null
          new_assignee_id: string | null
          new_event_id: string | null
          old_assignee_id: string
          operation: string
          org_id: string
          phase: string
          result_reason: string | null
          source_task_id: string
          target_task_id: string | null
          updated_at: string
        }
        Insert: {
          attempts?: number
          calendar_chain_id: string
          client_event_id?: string | null
          created_at?: string
          event_id?: string | null
          expected_generation: number
          id?: string
          last_error?: string | null
          new_assignee_id?: string | null
          new_event_id?: string | null
          old_assignee_id: string
          operation: string
          org_id: string
          phase?: string
          result_reason?: string | null
          source_task_id: string
          target_task_id?: string | null
          updated_at?: string
        }
        Update: {
          attempts?: number
          calendar_chain_id?: string
          client_event_id?: string | null
          created_at?: string
          event_id?: string | null
          expected_generation?: number
          id?: string
          last_error?: string | null
          new_assignee_id?: string | null
          new_event_id?: string | null
          old_assignee_id?: string
          operation?: string
          org_id?: string
          phase?: string
          result_reason?: string | null
          source_task_id?: string
          target_task_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "task_calendar_mutations_source_task_fkey"
            columns: ["source_task_id", "org_id", "calendar_chain_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id", "org_id", "calendar_chain_id"]
          },
          {
            foreignKeyName: "task_calendar_mutations_target_task_fkey"
            columns: ["target_task_id", "org_id", "calendar_chain_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id", "org_id", "calendar_chain_id"]
          },
        ]
      }
      task_reminder_deliveries: {
        Row: {
          attempts: number
          channel: string
          created_at: string
          id: string
          last_error: string | null
          org_id: string
          provider_message_id: string | null
          sent_at: string | null
          status: string
          task_id: string
        }
        Insert: {
          attempts?: number
          channel: string
          created_at?: string
          id?: string
          last_error?: string | null
          org_id: string
          provider_message_id?: string | null
          sent_at?: string | null
          status?: string
          task_id: string
        }
        Update: {
          attempts?: number
          channel?: string
          created_at?: string
          id?: string
          last_error?: string | null
          org_id?: string
          provider_message_id?: string | null
          sent_at?: string | null
          status?: string
          task_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "task_reminder_deliveries_task_org_fkey"
            columns: ["task_id", "org_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id", "org_id"]
          },
        ]
      }
      my_leads_feature_flags: {
        Row: {
          artifact_fetch: boolean
          auto_prompt: boolean
          call_next_strip: boolean
          call_screen: boolean
          callback_alert: boolean
          click_to_dial: boolean
          comp_queue: boolean
          contract_card: boolean
          facts_job: boolean
          native_matcher: boolean
          offer_projection: boolean
          org_id: string
          post_call_prompt: boolean
          seller_reminders: boolean
          updated_at: string
        }
        Insert: {
          artifact_fetch?: boolean
          auto_prompt?: boolean
          call_next_strip?: boolean
          call_screen?: boolean
          callback_alert?: boolean
          click_to_dial?: boolean
          comp_queue?: boolean
          contract_card?: boolean
          facts_job?: boolean
          native_matcher?: boolean
          offer_projection?: boolean
          org_id: string
          post_call_prompt?: boolean
          seller_reminders?: boolean
          updated_at?: string
        }
        Update: {
          artifact_fetch?: boolean
          auto_prompt?: boolean
          call_next_strip?: boolean
          call_screen?: boolean
          callback_alert?: boolean
          click_to_dial?: boolean
          comp_queue?: boolean
          contract_card?: boolean
          facts_job?: boolean
          native_matcher?: boolean
          offer_projection?: boolean
          org_id?: string
          post_call_prompt?: boolean
          seller_reminders?: boolean
          updated_at?: string
        }
        Relationships: []
      }
      my_leads_strip_overrides: {
        Row: {
          hidden_until: string | null
          member_id: string
          org_id: string
          pinned_at: string | null
          pinned_until: string | null
          property_id: string
          updated_at: string
        }
        Insert: {
          hidden_until?: string | null
          member_id: string
          org_id: string
          pinned_at?: string | null
          pinned_until?: string | null
          property_id: string
          updated_at?: string
        }
        Update: {
          hidden_until?: string | null
          member_id?: string
          org_id?: string
          pinned_at?: string | null
          pinned_until?: string | null
          property_id?: string
          updated_at?: string
        }
        Relationships: []
      }
      tasks: {
        Row: {
          assignee_id: string
          calendar_chain_id: string | null
          calendar_generation: number
          completed_at: string | null
          completed_by: string | null
          contact_id: string | null
          created_at: string
          created_by: string
          description: string | null
          due_at: string
          end_at: string | null
          google_calendar_event_id: string | null
          id: string
          lead_next_action_idempotency_key: string | null
          location: string | null
          mode: string
          next_step_kind: string
          org_id: string
          outcome: string | null
          related_property_id: string | null
          reminder_claimed_at: string | null
          slack_channel_id: string | null
          slack_message_ts: string | null
          snoozed_until: string | null
          source_key: string | null
          status: string
          title: string
          type: string
          updated_at: string
        }
        Insert: {
          assignee_id: string
          calendar_chain_id?: string | null
          calendar_generation?: number
          completed_at?: string | null
          completed_by?: string | null
          contact_id?: string | null
          created_at?: string
          created_by: string
          description?: string | null
          due_at: string
          end_at?: string | null
          google_calendar_event_id?: string | null
          id?: string
          lead_next_action_idempotency_key?: string | null
          location?: string | null
          mode?: string
          org_id: string
          outcome?: string | null
          related_property_id?: string | null
          reminder_claimed_at?: string | null
          slack_channel_id?: string | null
          slack_message_ts?: string | null
          snoozed_until?: string | null
          source_key?: string | null
          status?: string
          title: string
          type: string
          updated_at?: string
        }
        Update: {
          assignee_id?: string
          calendar_chain_id?: string | null
          calendar_generation?: number
          completed_at?: string | null
          completed_by?: string | null
          contact_id?: string | null
          created_at?: string
          created_by?: string
          description?: string | null
          due_at?: string
          end_at?: string | null
          google_calendar_event_id?: string | null
          id?: string
          lead_next_action_idempotency_key?: string | null
          location?: string | null
          mode?: string
          org_id?: string
          outcome?: string | null
          related_property_id?: string | null
          reminder_claimed_at?: string | null
          slack_channel_id?: string | null
          slack_message_ts?: string | null
          snoozed_until?: string | null
          source_key?: string | null
          status?: string
          title?: string
          type?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "tasks_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_related_property_org_fkey"
            columns: ["related_property_id", "org_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id", "org_id"]
          },
          {
            foreignKeyName: "tasks_contact_org_fkey"
            columns: ["contact_id", "org_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id", "org_id"]
          },
        ]
      }
      test_sms_log: {
        Row: {
          body: string
          external_id: string | null
          from_number: string
          id: string
          provider: string
          raw_payload: Json
          received_at: string
          signature_verified: boolean
          to_number: string
        }
        Insert: {
          body: string
          external_id?: string | null
          from_number: string
          id?: string
          provider?: string
          raw_payload: Json
          received_at?: string
          signature_verified?: boolean
          to_number: string
        }
        Update: {
          body?: string
          external_id?: string | null
          from_number?: string
          id?: string
          provider?: string
          raw_payload?: Json
          received_at?: string
          signature_verified?: boolean
          to_number?: string
        }
        Relationships: []
      }
      slack_installations: {
        Row: { id: string; org_id: string; team_id: string; app_id: string; team_name: string | null; bot_user_id: string; bot_token_encrypted: string; scopes: string[]; installation_version: number; status: string; installed_by: string; revoked_at: string | null; revoked_reason: string | null; created_at: string; updated_at: string }
        Insert: { id?: string; org_id: string; team_id: string; app_id: string; team_name?: string | null; bot_user_id: string; bot_token_encrypted: string; scopes?: string[]; installation_version?: number; status?: string; installed_by: string; revoked_at?: string | null; revoked_reason?: string | null; created_at?: string; updated_at?: string }
        Update: { team_name?: string | null; bot_user_id?: string; bot_token_encrypted?: string; scopes?: string[]; installation_version?: number; status?: string; installed_by?: string; revoked_at?: string | null; revoked_reason?: string | null; updated_at?: string }
        Relationships: []
      }
      slack_preview_policies: {
        Row: { installation_id: string; org_id: string; mode: string; policy_revision: number; acknowledged_by: string | null; acknowledged_at: string | null; disabled_at: string | null; disabled_reason: string | null; created_at: string; updated_at: string }
        Insert: { installation_id: string; org_id: string; mode?: string; policy_revision?: number; acknowledged_by?: string | null; acknowledged_at?: string | null; disabled_at?: string | null; disabled_reason?: string | null; created_at?: string; updated_at?: string }
        Update: { org_id?: string; mode?: string; policy_revision?: number; acknowledged_by?: string | null; acknowledged_at?: string | null; disabled_at?: string | null; disabled_reason?: string | null; updated_at?: string }
        Relationships: []
      }
      slack_channel_denials: {
        Row: { installation_id: string; org_id: string; channel_id: string; source_event_id: string | null; denied_reason: string; denied_at: string; updated_at: string }
        Insert: { installation_id: string; org_id: string; channel_id: string; source_event_id?: string | null; denied_reason: string; denied_at?: string; updated_at?: string }
        Update: { source_event_id?: string | null; denied_reason?: string; updated_at?: string }
        Relationships: []
      }
      slack_account_links: {
        Row: { id: string; installation_id: string; org_id: string; user_id: string; slack_user_id: string; status: string; verified_at: string; revoked_at: string | null; created_at: string; updated_at: string }
        Insert: { id?: string; installation_id: string; org_id: string; user_id: string; slack_user_id: string; status?: string; verified_at?: string; revoked_at?: string | null; created_at?: string; updated_at?: string }
        Update: { slack_user_id?: string; status?: string; verified_at?: string; revoked_at?: string | null; updated_at?: string }
        Relationships: []
      }
      slack_channel_approvals: {
        Row: { id: string; installation_id: string; org_id: string; channel_id: string; sharing_policy_acknowledged: boolean; status: string; approved_by: string; approved_at: string; revoked_at: string | null; revoked_reason: string | null; created_at: string; updated_at: string }
        Insert: { id?: string; installation_id: string; org_id: string; channel_id: string; sharing_policy_acknowledged?: boolean; status?: string; approved_by: string; approved_at?: string; revoked_at?: string | null; revoked_reason?: string | null; created_at?: string; updated_at?: string }
        Update: { sharing_policy_acknowledged?: boolean; status?: string; approved_by?: string; approved_at?: string; revoked_at?: string | null; revoked_reason?: string | null; updated_at?: string }
        Relationships: []
      }
      slack_oauth_nonces: {
        Row: { nonce_hash: string; user_id: string; org_id: string; purpose: string; return_path: string | null; expires_at: string; used_at: string | null; created_at: string }
        Insert: { nonce_hash: string; user_id: string; org_id: string; purpose?: string; return_path?: string | null; expires_at: string; used_at?: string | null; created_at?: string }
        Update: { used_at?: string | null }
        Relationships: []
      }
      slack_event_receipts: {
        Row: { id: string; team_id: string; app_id: string; event_id: string; event_type: string; event_time: string | null; channel_id: string | null; message_ts: string | null; poster_slack_user_id: string | null; status: string; denial_code: string | null; created_at: string; updated_at: string }
        Insert: { id?: string; team_id: string; app_id: string; event_id: string; event_type: string; event_time?: string | null; channel_id?: string | null; message_ts?: string | null; poster_slack_user_id?: string | null; status?: string; denial_code?: string | null; created_at?: string; updated_at?: string }
        Update: { status?: string; denial_code?: string | null; updated_at?: string }
        Relationships: []
      }
      slack_unfurl_jobs: {
        Row: { id: string; receipt_id: string; installation_id: string | null; installation_version: number | null; policy_revision: number | null; org_id: string | null; team_id: string; app_id: string; channel_id: string; message_ts: string; poster_slack_user_id: string; event_time: string; status: string; attempts: number; max_attempts: number; next_attempt_at: string; lease_expires_at: string | null; claim_token: string | null; last_error_code: string | null; expires_at: string; created_at: string; updated_at: string }
        Insert: { id?: string; receipt_id: string; installation_id?: string | null; installation_version?: number | null; policy_revision?: number | null; org_id?: string | null; team_id: string; app_id: string; channel_id: string; message_ts: string; poster_slack_user_id: string; event_time: string; status?: string; attempts?: number; max_attempts?: number; next_attempt_at?: string; lease_expires_at?: string | null; claim_token?: string | null; last_error_code?: string | null; expires_at: string; created_at?: string; updated_at?: string }
        Update: { status?: string; attempts?: number; next_attempt_at?: string; lease_expires_at?: string | null; claim_token?: string | null; last_error_code?: string | null; updated_at?: string }
        Relationships: []
      }
      slack_unfurl_job_urls: {
        Row: { job_id: string; url_key: string; lead_id: string | null; lookup_status: string | null; authorization_status: string | null; last_error_code: string | null; updated_at: string }
        Insert: { job_id: string; url_key: string; lead_id?: string | null; lookup_status?: string | null; authorization_status?: string | null; last_error_code?: string | null; updated_at?: string }
        Update: { lead_id?: string | null; lookup_status?: string | null; authorization_status?: string | null; last_error_code?: string | null; updated_at?: string }
        Relationships: []
      }
      user_integration_prefs: {
        Row: {
          channel: string
          created_at: string
          enabled: boolean
          reminder_phone: string | null
          timezone: string
          updated_at: string
          user_id: string
        }
        Insert: {
          channel: string
          created_at?: string
          enabled?: boolean
          reminder_phone?: string | null
          timezone?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          channel?: string
          created_at?: string
          enabled?: boolean
          reminder_phone?: string | null
          timezone?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      esign_requests: {
        Row: {
          completed_at: string | null
          created_at: string
          created_by: string
          delivery_state: Database["public"]["Enums"]["esign_delivery_state"]
          delivery_state_entered_at: string
          details_url: string | null
          error_message: string | null
          id: string
          live_send_reserved_at: string | null
          merge_value_snapshot: Json
          org_id: string
          payload_hash: string
          property_id: string
          provider_remaining_at_claim: number | null
          provider_event_at: string | null
          retry_of_request_id: string | null
          send_intent_id: string
          sent_at: string | null
          sign_request_id: string | null
          signed_pdf_path: string | null
          signer_snapshot: Json
          status: Database["public"]["Enums"]["esign_request_status"]
          template_id: string
          test_mode: boolean
          updated_at: string
          updated_by: string | null
          void_claim_token: string | null
          void_claimed_at: string | null
          void_requested_at: string | null
        }
        Insert: {
          completed_at?: string | null
          created_at?: string
          created_by: string
          delivery_state?: Database["public"]["Enums"]["esign_delivery_state"]
          delivery_state_entered_at?: string
          details_url?: string | null
          error_message?: string | null
          id?: string
          live_send_reserved_at?: string | null
          merge_value_snapshot?: Json
          org_id: string
          payload_hash: string
          property_id: string
          provider_remaining_at_claim?: number | null
          provider_event_at?: string | null
          retry_of_request_id?: string | null
          send_intent_id: string
          sent_at?: string | null
          sign_request_id?: string | null
          signed_pdf_path?: string | null
          signer_snapshot: Json
          status?: Database["public"]["Enums"]["esign_request_status"]
          template_id: string
          test_mode?: boolean
          updated_at?: string
          updated_by?: string | null
          void_claim_token?: string | null
          void_claimed_at?: string | null
          void_requested_at?: string | null
        }
        Update: {
          completed_at?: string | null
          created_at?: string
          created_by?: string
          delivery_state?: Database["public"]["Enums"]["esign_delivery_state"]
          delivery_state_entered_at?: string
          details_url?: string | null
          error_message?: string | null
          id?: string
          live_send_reserved_at?: string | null
          merge_value_snapshot?: Json
          org_id?: string
          payload_hash?: string
          property_id?: string
          provider_remaining_at_claim?: number | null
          provider_event_at?: string | null
          retry_of_request_id?: string | null
          send_intent_id?: string
          sent_at?: string | null
          sign_request_id?: string | null
          signed_pdf_path?: string | null
          signer_snapshot?: Json
          status?: Database["public"]["Enums"]["esign_request_status"]
          template_id?: string
          test_mode?: boolean
          updated_at?: string
          updated_by?: string | null
          void_claim_token?: string | null
          void_claimed_at?: string | null
          void_requested_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "esign_requests_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "esign_requests_property_org_fkey"
            columns: ["property_id", "org_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id", "org_id"]
          },
          {
            foreignKeyName: "esign_requests_retry_org_fkey"
            columns: ["retry_of_request_id", "org_id"]
            isOneToOne: false
            referencedRelation: "esign_requests"
            referencedColumns: ["id", "org_id"]
          },
          {
            foreignKeyName: "esign_requests_template_org_fkey"
            columns: ["template_id", "org_id"]
            isOneToOne: false
            referencedRelation: "esign_templates"
            referencedColumns: ["id", "org_id"]
          },
        ]
      }
      esign_request_signers: {
        Row: {
          created_at: string
          declined_at: string | null
          email_update_claim_actor_id: string | null
          email_update_claim_email: string | null
          email_update_claim_token: string | null
          email_update_claimed_at: string | null
          id: string
          last_reminded_at: string | null
          org_id: string
          provider_signature_id: string | null
          reminder_claim_token: string | null
          reminder_claimed_at: string | null
          request_id: string
          role_name: string
          signed_at: string | null
          signer_email: string
          signer_name: string
          signer_order: number
          status: string
          updated_at: string
          viewed_at: string | null
        }
        Insert: {
          created_at?: string
          declined_at?: string | null
          email_update_claim_actor_id?: string | null
          email_update_claim_email?: string | null
          email_update_claim_token?: string | null
          email_update_claimed_at?: string | null
          id?: string
          last_reminded_at?: string | null
          org_id: string
          provider_signature_id?: string | null
          reminder_claim_token?: string | null
          reminder_claimed_at?: string | null
          request_id: string
          role_name: string
          signed_at?: string | null
          signer_email: string
          signer_name: string
          signer_order: number
          status?: string
          updated_at?: string
          viewed_at?: string | null
        }
        Update: {
          created_at?: string
          declined_at?: string | null
          email_update_claim_actor_id?: string | null
          email_update_claim_email?: string | null
          email_update_claim_token?: string | null
          email_update_claimed_at?: string | null
          id?: string
          last_reminded_at?: string | null
          org_id?: string
          provider_signature_id?: string | null
          reminder_claim_token?: string | null
          reminder_claimed_at?: string | null
          request_id?: string
          role_name?: string
          signed_at?: string | null
          signer_email?: string
          signer_name?: string
          signer_order?: number
          status?: string
          updated_at?: string
          viewed_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "esign_request_signers_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "esign_request_signers_request_org_fkey"
            columns: ["request_id", "org_id"]
            isOneToOne: false
            referencedRelation: "esign_requests"
            referencedColumns: ["id", "org_id"]
          },
        ]
      }
      esign_template_staging_sources: {
        Row: {
          cleanup_attempted_at: string | null
          cleanup_claimed_at: string | null
          cleanup_error_code: string | null
          cleanup_outcome: string
          cleanup_token: string | null
          content_type: string
          created_at: string
          created_by: string
          id: string
          org_id: string
          prepared_at: string
          source_filename: string
          source_sha256: string
          source_size_bytes: number
          storage_bucket: string
          storage_path: string
          verification_state: string
          verified_at: string | null
        }
        Insert: {
          cleanup_attempted_at?: string | null
          cleanup_claimed_at?: string | null
          cleanup_error_code?: string | null
          cleanup_outcome?: string
          cleanup_token?: string | null
          content_type: string
          created_at?: string
          created_by: string
          id: string
          org_id: string
          prepared_at?: string
          source_filename: string
          source_sha256: string
          source_size_bytes: number
          storage_bucket?: string
          storage_path: string
          verification_state?: string
          verified_at?: string | null
        }
        Update: {
          cleanup_attempted_at?: string | null
          cleanup_claimed_at?: string | null
          cleanup_error_code?: string | null
          cleanup_outcome?: string
          cleanup_token?: string | null
          content_type?: string
          created_at?: string
          created_by?: string
          id?: string
          org_id?: string
          prepared_at?: string
          source_filename?: string
          source_sha256?: string
          source_size_bytes?: number
          storage_bucket?: string
          storage_path?: string
          verification_state?: string
          verified_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "esign_template_staging_sources_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      esign_templates: {
        Row: {
          abandoned_at: string | null
          abandoned_by: string | null
          created_at: string
          created_by: string
          deleted_at: string | null
          deleted_by: string | null
          document_type: string
          duplicate_of_template_id: string | null
          finalized_at: string | null
          id: string
          lifecycle_state: string
          merge_field_names: string[]
          name: string
          org_id: string
          preparation_error_code: string | null
          provider_account_id: string | null
          provider_create_claim_token_hash: string | null
          provider_create_claimed_at: string | null
          provider_create_error_code: string | null
          provider_create_invocation_started_at: string | null
          provider_create_last_released_token_hash: string | null
          provider_create_state: string | null
          provider_metadata: Json | null
          provider_metadata_attested_at: string | null
          provider_metadata_unavailable_at: string | null
          provider_metadata_unavailable_reason: string | null
          provider_sync_started_at: string | null
          seller_role: string
          sign_template_id: string | null
          signer_roles: Json
          source_content_type: string | null
          source_filename: string | null
          source_sha256: string | null
          source_size_bytes: number | null
          staging_deleted_at: string | null
          staging_path: string | null
          staging_source_id: string | null
          supersedes_template_id: string | null
          template_origin: string
          updated_at: string
          updated_by: string
        }
        Insert: {
          abandoned_at?: string | null
          abandoned_by?: string | null
          created_at?: string
          created_by: string
          deleted_at?: string | null
          deleted_by?: string | null
          document_type: string
          duplicate_of_template_id?: string | null
          finalized_at?: string | null
          id?: string
          lifecycle_state?: string
          merge_field_names: string[]
          name: string
          org_id: string
          preparation_error_code?: string | null
          provider_account_id?: string | null
          provider_create_claim_token_hash?: string | null
          provider_create_claimed_at?: string | null
          provider_create_error_code?: string | null
          provider_create_invocation_started_at?: string | null
          provider_create_last_released_token_hash?: string | null
          provider_create_state?: string | null
          provider_metadata?: Json | null
          provider_metadata_attested_at?: string | null
          provider_metadata_unavailable_at?: string | null
          provider_metadata_unavailable_reason?: string | null
          provider_sync_started_at?: string | null
          seller_role: string
          sign_template_id?: string | null
          signer_roles: Json
          source_content_type?: string | null
          source_filename?: string | null
          source_sha256?: string | null
          source_size_bytes?: number | null
          staging_deleted_at?: string | null
          staging_path?: string | null
          staging_source_id?: string | null
          supersedes_template_id?: string | null
          template_origin?: string
          updated_at?: string
          updated_by: string
        }
        Update: {
          abandoned_at?: string | null
          abandoned_by?: string | null
          created_at?: string
          created_by?: string
          deleted_at?: string | null
          deleted_by?: string | null
          document_type?: string
          duplicate_of_template_id?: string | null
          finalized_at?: string | null
          id?: string
          lifecycle_state?: string
          merge_field_names?: string[]
          name?: string
          org_id?: string
          preparation_error_code?: string | null
          provider_account_id?: string | null
          provider_create_claim_token_hash?: string | null
          provider_create_claimed_at?: string | null
          provider_create_error_code?: string | null
          provider_create_invocation_started_at?: string | null
          provider_create_last_released_token_hash?: string | null
          provider_create_state?: string | null
          provider_metadata?: Json | null
          provider_metadata_attested_at?: string | null
          provider_metadata_unavailable_at?: string | null
          provider_metadata_unavailable_reason?: string | null
          provider_sync_started_at?: string | null
          seller_role?: string
          sign_template_id?: string | null
          signer_roles?: Json
          source_content_type?: string | null
          source_filename?: string | null
          source_sha256?: string | null
          source_size_bytes?: number | null
          staging_deleted_at?: string | null
          staging_path?: string | null
          staging_source_id?: string | null
          supersedes_template_id?: string | null
          template_origin?: string
          updated_at?: string
          updated_by?: string
        }
        Relationships: [
          {
            foreignKeyName: "esign_templates_duplicate_org_fkey"
            columns: ["duplicate_of_template_id", "org_id"]
            isOneToOne: false
            referencedRelation: "esign_templates"
            referencedColumns: ["id", "org_id"]
          },
          {
            foreignKeyName: "esign_templates_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "esign_templates_staging_source_org_fkey"
            columns: ["staging_source_id", "org_id"]
            isOneToOne: false
            referencedRelation: "esign_template_staging_sources"
            referencedColumns: ["id", "org_id"]
          },
          {
            foreignKeyName: "esign_templates_supersedes_org_fkey"
            columns: ["supersedes_template_id", "org_id"]
            isOneToOne: false
            referencedRelation: "esign_templates"
            referencedColumns: ["id", "org_id"]
          },
        ]
      }
      esign_webhook_receipts: {
        Row: {
          attempt_count: number
          callback_consumer_id: string
          esign_request_id: string | null
          event_fingerprint: string
          event_hash: string
          event_type: string
          id: string
          org_id: string
          payload_hash: string
          processed_at: string | null
          processing_error: string | null
          processing_lease_id: string | null
          processing_started_at: string | null
          processing_status: string
          provider_event_at: string | null
          received_at: string
          related_signature_id: string | null
          safe_event_data: Json
          sign_request_id: string | null
        }
        Insert: {
          attempt_count?: number
          callback_consumer_id: string
          esign_request_id?: string | null
          event_fingerprint: string
          event_hash: string
          event_type: string
          id?: string
          org_id: string
          payload_hash: string
          processed_at?: string | null
          processing_error?: string | null
          processing_lease_id?: string | null
          processing_started_at?: string | null
          processing_status?: string
          provider_event_at?: string | null
          received_at?: string
          related_signature_id?: string | null
          safe_event_data: Json
          sign_request_id?: string | null
        }
        Update: {
          attempt_count?: number
          callback_consumer_id?: string
          esign_request_id?: string | null
          event_fingerprint?: string
          event_hash?: string
          event_type?: string
          id?: string
          org_id?: string
          payload_hash?: string
          processed_at?: string | null
          processing_error?: string | null
          processing_lease_id?: string | null
          processing_started_at?: string | null
          processing_status?: string
          provider_event_at?: string | null
          received_at?: string
          related_signature_id?: string | null
          safe_event_data?: Json
          sign_request_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "esign_webhook_receipts_callback_consumer_org_fkey"
            columns: ["callback_consumer_id", "org_id"]
            isOneToOne: false
            referencedRelation: "webhook_consumers"
            referencedColumns: ["id", "org_id"]
          },
          {
            foreignKeyName: "esign_webhook_receipts_request_org_fkey"
            columns: ["esign_request_id", "org_id"]
            isOneToOne: false
            referencedRelation: "esign_requests"
            referencedColumns: ["id", "org_id"]
          },
        ]
      }
      esign_completion_reconciliation_audits: {
        Row: {
          id: string
          org_id: string
          request_id: string
          receipt_id: string
          request_snapshot: Json
          signer_snapshot: Json
          reconciled_at: string
        }
        Insert: {
          id?: string
          org_id: string
          request_id: string
          receipt_id: string
          request_snapshot: Json
          signer_snapshot: Json
          reconciled_at?: string
        }
        Update: {
          id?: string
          org_id?: string
          request_id?: string
          receipt_id?: string
          request_snapshot?: Json
          signer_snapshot?: Json
          reconciled_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "esign_completion_reconciliation_audits_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "esign_completion_reconciliation_audits_request_id_org_id_fkey"
            columns: ["request_id", "org_id"]
            isOneToOne: true
            referencedRelation: "esign_requests"
            referencedColumns: ["id", "org_id"]
          },
        ]
      }
      esign_signed_artifact_archives: {
        Row: {
          id: string
          org_id: string
          request_id: string
          lead_file_id: string | null
          storage_path: string
          metadata_snapshot: Json
          reason: string
          archived_at: string
        }
        Insert: {
          id?: string
          org_id: string
          request_id: string
          lead_file_id?: string | null
          storage_path: string
          metadata_snapshot: Json
          reason: string
          archived_at?: string
        }
        Update: {
          id?: string
          org_id?: string
          request_id?: string
          lead_file_id?: string | null
          storage_path?: string
          metadata_snapshot?: Json
          reason?: string
          archived_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "esign_signed_artifact_archives_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "esign_signed_artifact_archives_request_id_org_id_fkey"
            columns: ["request_id", "org_id"]
            isOneToOne: false
            referencedRelation: "esign_requests"
            referencedColumns: ["id", "org_id"]
          },
        ]
      }
      lead_files: {
        Row: {
          content_type: string
          created_at: string
          created_by: string | null
          file_name: string
          id: string
          org_id: string
          property_id: string
          size_bytes: number
          source: string
          source_request_id: string
          storage_bucket: string
          storage_path: string
        }
        Insert: {
          content_type?: string
          created_at?: string
          created_by?: string | null
          file_name: string
          id?: string
          org_id: string
          property_id: string
          size_bytes: number
          source?: string
          source_request_id: string
          storage_bucket?: string
          storage_path: string
        }
        Update: {
          content_type?: string
          created_at?: string
          created_by?: string | null
          file_name?: string
          id?: string
          org_id?: string
          property_id?: string
          size_bytes?: number
          source?: string
          source_request_id?: string
          storage_bucket?: string
          storage_path?: string
        }
        Relationships: [
          {
            foreignKeyName: "lead_files_property_org_fkey"
            columns: ["property_id", "org_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id", "org_id"]
          },
          {
            foreignKeyName: "lead_files_request_org_fkey"
            columns: ["source_request_id", "org_id"]
            isOneToOne: false
            referencedRelation: "esign_requests"
            referencedColumns: ["id", "org_id"]
          },
        ]
      }
      org_esign_integrations: {
        Row: {
          api_key_encrypted: string | null
          api_key_last_four: string | null
          callback_consumer_id: string
          callback_verified_at: string | null
          client_id: string | null
          connected_by: string
          created_at: string
          disconnect_pending_at: string | null
          disconnect_requested_by: string | null
          id: string
          live_send_monthly_limit: number
          live_send_monthly_period_key: string
          live_send_monthly_period_started_at: string
          live_send_monthly_used: number
          org_id: string
          provider: string
          provider_account_id: string | null
          sending_enabled: boolean
          test_mode: boolean
          updated_at: string
          updated_by: string
        }
        Insert: {
          api_key_encrypted?: string | null
          api_key_last_four?: string | null
          callback_consumer_id: string
          callback_verified_at?: string | null
          client_id?: string | null
          connected_by: string
          created_at?: string
          disconnect_pending_at?: string | null
          disconnect_requested_by?: string | null
          id?: string
          live_send_monthly_limit?: number
          live_send_monthly_period_key?: string
          live_send_monthly_period_started_at?: string
          live_send_monthly_used?: number
          org_id: string
          provider?: string
          provider_account_id?: string | null
          sending_enabled?: boolean
          test_mode?: boolean
          updated_at?: string
          updated_by: string
        }
        Update: {
          api_key_encrypted?: string | null
          api_key_last_four?: string | null
          callback_consumer_id?: string
          callback_verified_at?: string | null
          client_id?: string | null
          connected_by?: string
          created_at?: string
          disconnect_pending_at?: string | null
          disconnect_requested_by?: string | null
          id?: string
          live_send_monthly_limit?: number
          live_send_monthly_period_key?: string
          live_send_monthly_period_started_at?: string
          live_send_monthly_used?: number
          org_id?: string
          provider?: string
          provider_account_id?: string | null
          sending_enabled?: boolean
          test_mode?: boolean
          updated_at?: string
          updated_by?: string
        }
        Relationships: [
          {
            foreignKeyName: "org_esign_integrations_callback_consumer_org_fkey"
            columns: ["callback_consumer_id", "org_id"]
            isOneToOne: true
            referencedRelation: "webhook_consumers"
            referencedColumns: ["id", "org_id"]
          },
          {
            foreignKeyName: "org_esign_integrations_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      user_oauth_tokens: {
        Row: {
          access_token_encrypted: string
          access_token_expires_at: string | null
          created_at: string
          external_account_id: string | null
          provider: string
          refresh_token_encrypted: string | null
          scopes: string[]
          token_type: string
          updated_at: string
          user_id: string
        }
        Insert: {
          access_token_encrypted: string
          access_token_expires_at?: string | null
          created_at?: string
          external_account_id?: string | null
          provider: string
          refresh_token_encrypted?: string | null
          scopes?: string[]
          token_type: string
          updated_at?: string
          user_id: string
        }
        Update: {
          access_token_encrypted?: string
          access_token_expires_at?: string | null
          created_at?: string
          external_account_id?: string | null
          provider?: string
          refresh_token_encrypted?: string | null
          scopes?: string[]
          token_type?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      webhook_consumers: {
        Row: {
          consumer_type: string
          created_at: string
          created_by: string | null
          default_source: string | null
          enabled: boolean
          id: string
          last_used_at: string | null
          name: string
          notes: string | null
          org_id: string
          revoked_at: string | null
          secret_hash: string
        }
        Insert: {
          consumer_type: string
          created_at?: string
          created_by?: string | null
          default_source?: string | null
          enabled?: boolean
          id?: string
          last_used_at?: string | null
          name: string
          notes?: string | null
          org_id?: string
          revoked_at?: string | null
          secret_hash: string
        }
        Update: {
          consumer_type?: string
          created_at?: string
          created_by?: string | null
          default_source?: string | null
          enabled?: boolean
          id?: string
          last_used_at?: string | null
          name?: string
          notes?: string | null
          org_id?: string
          revoked_at?: string | null
          secret_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "webhook_consumers_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      webhook_events: {
        Row: {
          error_message: string | null
          event_type: string
          external_id: string
          id: string
          org_id: string
          payload: Json
          processed_at: string | null
          processing_started_at: string | null
          processing_status: string
          provider: string
          request_hash: string | null
          received_at: string
          reconciliation_attempts: number
          reconciliation_next_attempt_at: string | null
          reconciliation_quarantined_at: string | null
          signature_verified: boolean
        }
        Insert: {
          error_message?: string | null
          event_type: string
          external_id: string
          id?: string
          org_id?: string
          payload: Json
          processed_at?: string | null
          processing_started_at?: string | null
          processing_status?: string
          provider: string
          request_hash?: string | null
          received_at?: string
          reconciliation_attempts?: number
          reconciliation_next_attempt_at?: string | null
          reconciliation_quarantined_at?: string | null
          signature_verified?: boolean
        }
        Update: {
          error_message?: string | null
          event_type?: string
          external_id?: string
          id?: string
          org_id?: string
          payload?: Json
          processed_at?: string | null
          processing_started_at?: string | null
          processing_status?: string
          provider?: string
          request_hash?: string | null
          received_at?: string
          reconciliation_attempts?: number
          reconciliation_next_attempt_at?: string | null
          reconciliation_quarantined_at?: string | null
          signature_verified?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "webhook_events_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      zip_county_xref: {
        Row: {
          fips_code: string
          is_primary: boolean
          zip: string
        }
        Insert: {
          fips_code: string
          is_primary?: boolean
          zip: string
        }
        Update: {
          fips_code?: string
          is_primary?: boolean
          zip?: string
        }
        Relationships: [
          {
            foreignKeyName: "zip_county_xref_fips_code_fkey"
            columns: ["fips_code"]
            isOneToOne: false
            referencedRelation: "fips_codes"
            referencedColumns: ["fips_code"]
          },
        ]
      }
      message_threads: {
        Row: {
          ai_last_delivery_error: string | null
          ai_last_delivery_status: string | null
          ai_responder_message_id: string | null
          ai_responder_reason: string | null
          ai_responder_status: string | null
          ai_responder_status_at: string | null
          channel: string
          contact_id: string
          conversation_id: string
          created_at: string
          id: string
          org_id: string
          property_id: string
          updated_at: string
        }
        Insert: {
          ai_last_delivery_error?: string | null
          ai_last_delivery_status?: string | null
          ai_responder_message_id?: string | null
          ai_responder_reason?: string | null
          ai_responder_status?: string | null
          ai_responder_status_at?: string | null
          channel: string
          contact_id: string
          conversation_id?: string
          created_at?: string
          id?: string
          org_id?: string
          property_id: string
          updated_at?: string
        }
        Update: {
          ai_last_delivery_error?: string | null
          ai_last_delivery_status?: string | null
          ai_responder_message_id?: string | null
          ai_responder_reason?: string | null
          ai_responder_status?: string | null
          ai_responder_status_at?: string | null
          channel?: string
          contact_id?: string
          conversation_id?: string
          created_at?: string
          id?: string
          org_id?: string
          property_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "message_threads_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_threads_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_threads_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      voicemail_drops: {
        Row: {
          attempt_outcome: string
          audio_kind: string
          completed_at: string | null
          contact_id: string | null
          cost: number | null
          created_at: string
          drop_id: string | null
          enrollment_id: string | null
          id: string
          idempotency_key: string
          org_id: string
          proof_url: string | null
          proof_url_at: string | null
          proof_storage_path: string | null
          proof_content_type: string | null
          proof_size_bytes: number | null
          proof_fetched_at: string | null
          proof_copy_status: string | null
          proof_copy_attempts: number
          proof_copy_next_at: string | null
          proof_copy_error: string | null
          property_id: string | null
          provider: string
          provider_payload: Json | null
          queued_at: string | null
          reason: string | null
          reason_code: string | null
          rendered_script: string | null
          status: string
          step_run_id: string
          to_phone: string
        }
        Insert: {
          attempt_outcome?: string
          audio_kind: string
          completed_at?: string | null
          contact_id?: string | null
          cost?: number | null
          created_at?: string
          drop_id?: string | null
          enrollment_id?: string | null
          id?: string
          idempotency_key: string
          org_id: string
          proof_url?: string | null
          proof_url_at?: string | null
          proof_storage_path?: string | null
          proof_content_type?: string | null
          proof_size_bytes?: number | null
          proof_fetched_at?: string | null
          proof_copy_status?: string | null
          proof_copy_attempts?: number
          proof_copy_next_at?: string | null
          proof_copy_error?: string | null
          property_id?: string | null
          provider: string
          provider_payload?: Json | null
          queued_at?: string | null
          reason?: string | null
          reason_code?: string | null
          rendered_script?: string | null
          status?: string
          step_run_id: string
          to_phone: string
        }
        Update: {
          attempt_outcome?: string
          audio_kind?: string
          completed_at?: string | null
          contact_id?: string | null
          cost?: number | null
          created_at?: string
          drop_id?: string | null
          enrollment_id?: string | null
          id?: string
          idempotency_key?: string
          org_id?: string
          proof_url?: string | null
          proof_url_at?: string | null
          proof_storage_path?: string | null
          proof_content_type?: string | null
          proof_size_bytes?: number | null
          proof_fetched_at?: string | null
          proof_copy_status?: string | null
          proof_copy_attempts?: number
          proof_copy_next_at?: string | null
          proof_copy_error?: string | null
          property_id?: string | null
          provider?: string
          provider_payload?: Json | null
          queued_at?: string | null
          reason?: string | null
          reason_code?: string | null
          rendered_script?: string | null
          status?: string
          step_run_id?: string
          to_phone?: string
        }
        Relationships: [
          {
            foreignKeyName: "voicemail_drops_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "voicemail_drops_enrollment_id_fkey"
            columns: ["enrollment_id"]
            isOneToOne: false
            referencedRelation: "sequence_enrollments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "voicemail_drops_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "voicemail_drops_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "leads_board"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "voicemail_drops_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "leads_unskip_traced"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "voicemail_drops_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "voicemail_drops_step_run_id_fkey"
            columns: ["step_run_id"]
            isOneToOne: true
            referencedRelation: "sequence_step_runs"
            referencedColumns: ["id"]
          },
        ]
      }
      voicemail_templates: {
        Row: {
          category: string
          content: string
          created_at: string
          created_by: string | null
          deleted_at: string | null
          id: string
          name: string
          org_id: string
          updated_at: string
        }
        Insert: {
          category: string
          content: string
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          id?: string
          name: string
          org_id: string
          updated_at?: string
        }
        Update: {
          category?: string
          content?: string
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          id?: string
          name?: string
          org_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "voicemail_templates_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      available_esign_templates: {
        Row: {
          abandoned_at: string | null
          abandoned_by: string | null
          created_at: string | null
          created_by: string | null
          deleted_at: string | null
          deleted_by: string | null
          document_type: string | null
          duplicate_of_template_id: string | null
          finalized_at: string | null
          id: string | null
          lifecycle_state: string | null
          merge_field_names: string[] | null
          name: string | null
          org_id: string | null
          preparation_error_code: string | null
          provider_metadata: Json | null
          provider_metadata_attested_at: string | null
          provider_metadata_unavailable_at: string | null
          provider_metadata_unavailable_reason: string | null
          seller_role: string | null
          sign_template_id: string | null
          signer_roles: Json | null
          source_content_type: string | null
          source_filename: string | null
          source_sha256: string | null
          source_size_bytes: number | null
          staging_deleted_at: string | null
          staging_path: string | null
          staging_source_id: string | null
          supersedes_template_id: string | null
          template_origin: string | null
          updated_at: string | null
          updated_by: string | null
        }
        Insert: {
          abandoned_at?: string | null
          abandoned_by?: string | null
          created_at?: string | null
          created_by?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          document_type?: string | null
          duplicate_of_template_id?: string | null
          finalized_at?: string | null
          id?: string | null
          lifecycle_state?: string | null
          merge_field_names?: string[] | null
          name?: string | null
          org_id?: string | null
          preparation_error_code?: string | null
          provider_metadata?: Json | null
          provider_metadata_attested_at?: string | null
          provider_metadata_unavailable_at?: string | null
          provider_metadata_unavailable_reason?: string | null
          seller_role?: string | null
          sign_template_id?: string | null
          signer_roles?: Json | null
          source_content_type?: string | null
          source_filename?: string | null
          source_sha256?: string | null
          source_size_bytes?: number | null
          staging_deleted_at?: string | null
          staging_path?: string | null
          staging_source_id?: string | null
          supersedes_template_id?: string | null
          template_origin?: string | null
          updated_at?: string | null
          updated_by?: string | null
        }
        Update: {
          abandoned_at?: string | null
          abandoned_by?: string | null
          created_at?: string | null
          created_by?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          document_type?: string | null
          duplicate_of_template_id?: string | null
          finalized_at?: string | null
          id?: string | null
          lifecycle_state?: string | null
          merge_field_names?: string[] | null
          name?: string | null
          org_id?: string | null
          preparation_error_code?: string | null
          provider_metadata?: Json | null
          provider_metadata_attested_at?: string | null
          provider_metadata_unavailable_at?: string | null
          provider_metadata_unavailable_reason?: string | null
          seller_role?: string | null
          sign_template_id?: string | null
          signer_roles?: Json | null
          source_content_type?: string | null
          source_filename?: string | null
          source_sha256?: string | null
          source_size_bytes?: number | null
          staging_deleted_at?: string | null
          staging_path?: string | null
          staging_source_id?: string | null
          supersedes_template_id?: string | null
          template_origin?: string | null
          updated_at?: string | null
          updated_by?: string | null
        }
        Relationships: []
      }
      // Hand-inserted 2026-09-21 for migration
      // 20261008142100_jev_needs_decision_eligibility_view.sql (fable
      // re-review of e5d001bb, jev-root-round17-fable2-fixes.md, finding
      // 2). security_invoker view over sms_classification_runs — same
      // Row shape as NEEDS_DECISION_CLASSIFIER_EVENT_SELECT's source
      // columns.
      jev_needs_decision_classifier_events: {
        Row: {
          id: string | null
          org_id: string | null
          property_id: string | null
          conversation_id: string | null
          source_inbound_message_id: string | null
          resolved_outcome: string | null
          fallback_reason: string | null
          model: string | null
          schema_version: string | null
          policy_version: string | null
          decision: Json | null
          created_at: string | null
        }
        Relationships: [
          {
            foreignKeyName: "sms_classification_runs_property_org_fkey"
            columns: ["property_id", "org_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id", "org_id"]
          },
          {
            foreignKeyName: "sms_classification_runs_source_inbound_message_id_fkey"
            columns: ["source_inbound_message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
        ]
      }
      leads_board: {
        Row: {
          absentee_flag: boolean | null
          address: string
          assigned_user_id: string | null
          cass_status: string | null
          city: string
          created_at: string
          deleted_at: string | null
          has_unread: boolean
          homeowner: Json | null
          homeowner_sms_opted_out: boolean | null
          homeowner_sms_opted_out_at: string | null
          id: string
          has_active_sequence: boolean
          is_dnc_locked: boolean
          is_skip_traced: boolean
          is_stale: boolean
          is_vacant: boolean | null
          last_message_body: string | null
          last_message_created_at: string | null
          last_message_direction: string | null
          market: string | null
          motivation_level: string | null
          next_task_due_at: string | null
          next_task_id: string | null
          next_task_title: string | null
          outreach_dispo: string | null
          search_text: string
          sequence_ended_without_follow_up: boolean
          state: string
          status: string
          zip: string | null
        }
        Relationships: []
      }
      leads_unskip_traced: {
        Row: {
          absentee_flag: boolean | null
          address: string
          assigned_user_id: string | null
          cass_status: string | null
          city: string
          created_at: string
          deleted_at: string | null
          has_unread: boolean
          homeowner: Json | null
          id: string
          has_active_sequence: boolean
          is_dnc_locked: boolean
          is_skip_traced: boolean
          is_stale: boolean
          is_vacant: boolean | null
          last_message_body: string | null
          last_message_created_at: string | null
          last_message_direction: string | null
          market: string | null
          motivation_level: string | null
          next_task_due_at: string | null
          next_task_id: string | null
          next_task_title: string | null
          outreach_dispo: string | null
          search_text: string
          sequence_ended_without_follow_up: boolean
          state: string
          status: string
          zip: string | null
        }
        Relationships: []
      }
      property_stack_counts: {
        Row: {
          list_ids: string[] | null
          property_id: string | null
          stack_count: number | null
        }
        Relationships: [
          {
            foreignKeyName: "property_lists_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      fn_norma_pause_inbound_lookups: { Args: Record<string, never>; Returns: undefined }
      fn_norma_claim_inbound_recordings: { Args: Record<string, never>; Returns: { id: string; provider_call_id: string; from_e164: string; to_e164: string; reconciliation_attempts: number; lease_id: string }[] }
      fn_norma_start_inbound_lookup: { Args: { p_lease_id: string; p_call_id: string }; Returns: boolean }
      fn_norma_checkpoint_inbound_lookup: { Args: { p_call_id: string; p_attempts: number; p_lease_id: string; p_state: string }; Returns: boolean }
      fn_norma_finish_inbound_lookup: { Args: { p_lease_id: string; p_denied?: boolean }; Returns: undefined }
      fn_norma_associate_inbound_call: { Args: { p_call_id: string; p_property_id: string; p_expected_updated_at: string }; Returns: string }
      fn_norma_ingest_inbound_call: { Args: { p_call_id: string; p_from: string; p_to: string; p_completed: boolean; p_recording_state: string }; Returns: string | null }
      fn_norma_start_recording_lookup: { Args: { p_lease_id: string }; Returns: boolean }
      fn_norma_claim_recordings: { Args: Record<PropertyKey, never>; Returns: { request_id: string; attempt: number; provider_call_id: string; phone_e164: string; lookup_attempts: number; lease_id: string }[] }
      fn_norma_checkpoint_recording: { Args: { p_request_id: string; p_attempt: number; p_call_id: string; p_lookup_attempts: number; p_lease_id: string; p_state: string }; Returns: boolean }
      fn_norma_finish_recording_lookup: { Args: { p_lease_id: string; p_denied?: boolean }; Returns: undefined }
      fn_norma_seed_recordings: { Args: Record<PropertyKey, never>; Returns: number }

      direct_call_active_for_operator: { Args: { p_user: string }; Returns: Database["public"]["Tables"]["direct_calls"]["Row"][] }
      direct_call_operator_busy: { Args: { p_user: string }; Returns: string | null }
      direct_call_begin: { Args: { p_org: string; p_operator: string; p_property: string | null; p_contact: string | null; p_destination: string; p_caller: string; p_request: string; p_time_limit_secs: number; p_preparation_property: string | null }; Returns: { outcome: string; call_id: string | null }[] }
      direct_call_cancel_request: { Args: { p_org: string; p_operator: string; p_request: string }; Returns: { outcome: string; call_id: string | null }[] }
      direct_call_apply: { Args: { p_id: string; p_statuses: string[]; p_patch: Json; p_cleanups: Json }; Returns: Database["public"]["Tables"]["direct_calls"]["Row"][] }
      direct_call_dial_succeeded: { Args: { p_id: string; p_leg: string; p_role: string }; Returns: boolean }
      direct_call_dial_started: { Args: { p_id: string; p_role: string; p_started_at: string; p_timeout_secs: number; p_time_limit_secs: number }; Returns: boolean }
      direct_call_dial_rejected: { Args: { p_id: string; p_role: string }; Returns: undefined }
      direct_call_set_target: { Args: { p_id: string; p_property: string | null; p_contact: string | null; p_destination: string }; Returns: boolean }
      direct_call_discard_reservation: { Args: { p_id: string }; Returns: undefined }
      direct_call_cleanup_add_leg: { Args: { p_id: string; p_leg: string }; Returns: undefined }
      direct_call_cleanup_claim: { Args: { p_user: string; p_now: string; p_lease_secs: number; p_limit: number }; Returns: Database["public"]["Tables"]["direct_call_cleanups"]["Row"][] }
      direct_call_resume_claim: { Args: { p_user: string; p_now: string; p_lease_secs: number }; Returns: Database["public"]["Tables"]["direct_calls"]["Row"][] }
      direct_call_resume_done: { Args: { p_id: string }; Returns: undefined }
      fn_norma_hold_active: { Args: { p_property_id: string }; Returns: boolean }
      fn_norma_eligibility: { Args: { p_property_id: string; p_contact_id: string; p_phone_e164: string }; Returns: { eligible: boolean; block_reason: string | null }[] }
      fn_norma_pause_for_request: { Args: { p_request_id: string }; Returns: number }
      fn_norma_release_pauses: { Args: { p_request_id: string }; Returns: number }
      fn_norma_create_request: { Args: { p_property_id: string; p_contact_id: string; p_phone_e164: string; p_requested_by: string; p_rep_context: string | null; p_callback_assignee_id: string }; Returns: { outcome: string; request_id: string | null; idempotency_key: string | null; block_reason: string | null }[] }
      fn_norma_claim_dispatch: { Args: { p_request_id: string; p_expected_attempt?: number }; Returns: boolean }
      fn_norma_presend_fence: { Args: { p_request_id: string; p_expected_attempt?: number }; Returns: boolean }
      fn_norma_bind_call_id: { Args: { p_request_id: string; p_call_id: string; p_expected_attempt?: number }; Returns: string }
      fn_norma_mark_dispatch_rejected: { Args: { p_request_id: string; p_reason: string; p_expected_status?: string; p_expected_attempt?: number }; Returns: string }
      fn_norma_mark_dispatch_unknown: { Args: { p_request_id: string; p_reason: string; p_expected_attempt?: number }; Returns: string }
      fn_norma_mark_needs_review: { Args: { p_request_id: string; p_reason: string; p_expected_attempt?: number }; Returns: string }
      fn_norma_complete_call: { Args: { p_request_id: string; p_call_id: string; p_outcome: string; p_payload?: Json }; Returns: Json }
      fn_set_contact_main_phone: { Args: { p_org_id: string; p_property_id: string; p_e164: string; p_replace_e164: string | null; p_actor: string }; Returns: Json }
      fn_norma_mark_reviewed: { Args: { p_request_id: string; p_property_id: string; p_user_id: string }; Returns: Json }
      fn_norma_upgrade_pauses_for_reply: { Args: { p_property_id: string; p_reason: string }; Returns: number }
      sweep_resume_call_in_progress: { Args: { p_enrollment_ids: string[]; p_resume_at: string }; Returns: number }
      sequence_replace_steps: { Args: { p_sequence: string; p_steps: Json; p_name: string; p_description: string | null }; Returns: Json }
      sequence_step_stats: { Args: { p_org: string; p_sequence: string }; Returns: Array<{
        step_id: string; sent: number; replied: number; waiting: number;
      }> }
      sequence_copy_steps: { Args: { p_target: string; p_source: string }; Returns: number }
      dialpad_recording_playback_file_id: { Args: { p_capture_id: string; p_track: string; p_epoch: number }; Returns: string }
      fn_dialpad_recording_library_sources: { Args: { p_actor: string; p_scope: string }; Returns: Json }
      fn_dialpad_recording_playback_file: { Args: { p_actor: string; p_scope: string; p_file_id: string }; Returns: Json }
      sequence_overview_stats: { Args: { p_org: string }; Returns: Array<{
        id: string; name: string; description: string | null; active: boolean;
        append_opt_out: boolean; archived_at: string | null; created_at: string;
        created_by: string | null; step_count: number; active_enrollment_count: number;
        waiting: number; replied: number; finished_no_reply: number;
        couldnt_send: number; stopped: number; last_sent: string | null;
      }> }
      sequence_needs_person: { Args: { p_org: string }; Returns: Array<{
        property_id: string; sequence_id: string | null; bucket: string; reason: string; sequence_created_by: string | null;
      }> }
      sequence_needs_person_counts: { Args: { p_org: string; p_exclude_created_by?: string | null }; Returns: Array<{
        finished_no_reply: number; couldnt_send: number; needs_sequence: number;
      }> }
      sequence_needs_person_page: { Args: { p_org: string; p_bucket: string; p_offset: number; p_limit: number; p_exclude_created_by?: string | null }; Returns: Array<{
        property_id: string; sequence_id: string | null; bucket: string; reason: string; sequence_created_by: string | null;
      }> }
      fn_claim_dialpad_member_binding: { Args: { p_org_id: string; p_user_id: string; p_dialpad_user_id: string }; Returns: Json }
      fn_verify_dialpad_member_binding: { Args: { p_binding_id: string; p_verification_kind: string; p_verification_ref: string }; Returns: Json }
      fn_revoke_dialpad_member_binding: { Args: { p_binding_id: string; p_reason: string }; Returns: Json }
      fn_grant_dialpad_caller: { Args: { p_org_id: string; p_user_id: string; p_caller_number_e164: string; p_identity_type: string | null; p_identity_id: string | null; p_granted_by: string }; Returns: Json }
      fn_revoke_dialpad_caller_grant: { Args: { p_grant_id: string; p_revoked_by: string }; Returns: Json }
      fn_prepare_dialpad_call_intent: { Args: { p_org_id: string; p_rep_user_id: string; p_property_id: string; p_contact_id: string; p_phone_slot: number; p_idempotency_key: string; p_number_grant_id?: string | null; p_ttl_seconds?: number }; Returns: Json }
      fn_authorize_dialpad_dispatch: { Args: { p_org_id: string; p_rep_user_id: string; p_intent_id: string }; Returns: Json }
      fn_get_dialpad_call_status: { Args: { p_org_id: string; p_rep_user_id: string; p_intent_id: string }; Returns: Json }
      fn_cancel_dialpad_call_intent: { Args: { p_org_id: string; p_rep_user_id: string; p_intent_id: string }; Returns: Json }
      fn_ingest_dialpad_call_event: { Args: { p_org_id: string; p_connection_id: string; p_secret_version: number; p_payload: string }; Returns: Json }
      fn_match_dialpad_call_event: { Args: { p_event_id: string }; Returns: Json }
      fn_process_dialpad_call_event: { Args: { p_event_id: string }; Returns: Json }
      fn_list_dialpad_call_events_for_processing: { Args: { p_limit?: number }; Returns: string[] }
      fn_fail_stale_dialpad_intents: { Args: { p_cutoff_seconds?: number; p_limit?: number }; Returns: number }
      fn_list_ambiguous_native_calls: { Args: { p_org_id: string }; Returns: Json }
      fn_assign_native_call_to_lead: { Args: { p_org_id: string; p_provider_call_id: string; p_property_id: string }; Returns: Json }
      fn_claim_dialpad_artifact_fetches: { Args: { p_limit?: number; p_lease_seconds?: number; p_artifacts?: string[] }; Returns: Json }
      add_campaign_sender_numbers: {
        Args: { p_campaign_id: string; p_phones: string[] }
        Returns: {
            campaign_id: string
            created_at: string
            org_id: string
            paused_at: string | null
            phone_e164: string
            position: number
            provider: string
          }[]
      }
      admin_reassign_sms_sender: {
        Args: { p_org_id: string; p_sender_phone: string; p_seller_phone: string }
        Returns: undefined
      }
      admit_sms_submission: {
        Args: { p_from: string; p_org_id: string; p_seller_phone: string }
        Returns: string
      }
      adopt_sms_sender_assignments: {
        Args: { p_after_phone?: string | null; p_limit?: number; p_org_id: string }
        Returns: {
          seller_phone: string
          sender_phone: string | null
          source: string | null
          status: string
        }[]
      }
      campaign_kpis_by_sender: {
        Args: { p_campaign_id: string }
        Returns: {
          delivered: number
          failed: number
          from_address: string | null
          queued: number
          repliers: number
          sent_no_receipt: number
          sent_total: number
        }[]
      }
      fn_record_dialpad_artifact_result: {
        Args: { p_id: string; p_outcome: string; p_error?: string; p_text?: string; p_language?: string; p_summary?: string }
        Returns: Json
      }
      fn_resolve_dialpad_recording_links: { Args: { p_limit?: number }; Returns: Json }
      // P2 UI (2.6-2.10): hand-added beside the generated Dialpad block.
      fn_list_unacknowledged_call_prompts: { Args: { p_org_id: string; p_limit?: number; p_before_ended?: string | null; p_before_id?: string | null; p_horizon?: string }; Returns: Json }
      fn_acknowledge_call_prompt: { Args: { p_org_id: string; p_attempt_id: string; p_via: string }; Returns: Json }
      fn_my_leads_ack_legacy_call_prompts: { Args: { p_org_id: string; p_apply?: boolean; p_fingerprint?: string | null }; Returns: Json }
      fn_dialpad_call_slots: { Args: { p_org_id: string; p_rep_user_id: string; p_property_id: string; p_contact_id: string }; Returns: Json }
      fn_redact_dialpad_unmatched_events: { Args: { p_older_than?: string; p_limit?: number }; Returns: number }
      fn_my_leads_callbacks_due: { Args: { p_org_id: string; p_lookahead?: string; p_grace?: string }; Returns: Json }
      fn_open_dialpad_recording_capture: { Args: { p_org_id: string; p_rep_user_id: string; p_intent_id: string }; Returns: Json }
      fn_get_dialpad_recording_capture: { Args: { p_org_id: string; p_rep_user_id: string; p_capture_id: string }; Returns: Json }
      fn_close_dialpad_recording_capture: { Args: { p_org_id: string; p_capture_id: string; p_rep_user_id?: string | null; p_reason?: string | null }; Returns: Json }
      fn_mint_dialpad_recording_ingest_grant: { Args: { p_org_id: string; p_rep_user_id: string; p_capture_id: string; p_epoch: number; p_token_hash: string; p_ttl_seconds?: number }; Returns: Json }
      fn_mint_dialpad_recording_next_epoch: { Args: { p_org_id: string; p_rep_user_id: string; p_capture_id: string; p_expected_consumed_epoch: number; p_token_hash: string; p_ttl_seconds?: number }; Returns: Json }
      fn_consume_dialpad_recording_ingest_grant: { Args: { p_token_hash: string; p_worker_id: string }; Returns: Json }
      fn_record_dialpad_recording_chunk: { Args: { p_org_id: string; p_capture_id: string; p_track: string; p_epoch: number; p_seq: number; p_size_bytes: number; p_sha256: string; p_is_eof?: boolean }; Returns: Json }
      fn_mark_dialpad_recording_eof: { Args: { p_org_id: string; p_capture_id: string; p_track: string; p_epoch: number; p_eof_seq: number; p_eof_sha256: string }; Returns: Json }
      fn_get_dialpad_recording_lifecycle: { Args: { p_org_id: string; p_capture_id: string }; Returns: Json }
      fn_get_dialpad_recording_browser_status: { Args: { p_org_id: string; p_rep_user_id: string; p_capture_id: string }; Returns: Json }
      fn_get_dialpad_recording_seal_inputs: { Args: { p_capture_id: string; p_claim_token: string }; Returns: Json }
      fn_record_dialpad_recording_vad_ranges: { Args: { p_org_id: string; p_capture_id: string; p_track: string; p_epoch: number; p_batch_id: string; p_ranges: Json }; Returns: Json }
      fn_record_dialpad_recording_pcm_progress: { Args: { p_org_id: string; p_capture_id: string; p_track: string; p_epoch: number; p_batch_id: string; p_processed_through_sample: number; p_pcm_eof_sample?: number | null; p_source_sample_rate_hz?: number | null; p_source_channels?: number | null; p_source_codec?: string | null; p_degraded_reasons?: Json }; Returns: Json }
      fn_append_dialpad_recording_timing: { Args: { p_org_id: string; p_capture_id: string; p_epoch: number; p_batch_id: string; p_records: Json }; Returns: Json }
      fn_finish_dialpad_recording_timing: { Args: { p_org_id: string; p_capture_id: string; p_epoch: number; p_last_sequences: Json; p_outcome: string; p_reasons: Json }; Returns: Json }
      fn_get_dialpad_recording_vad_snapshot: { Args: { p_org_id: string; p_capture_id: string }; Returns: Json }
      fn_claim_dialpad_recording_seal_work: { Args: { p_worker_id: string; p_lease_seconds?: number }; Returns: Json }
      fn_register_dialpad_recording_result: { Args: { p_capture_id: string; p_claim_token: string; p_tracks: Json; p_failure_code?: string | null }; Returns: Json }
      fn_get_dialpad_recording_shadow_input: { Args: { p_org_id: string; p_capture_id: string }; Returns: Json }
      fn_finalize_dialpad_recording_shadow: { Args: { p_org_id: string; p_capture_id: string; p_expected_input_digest: string }; Returns: Json }
      fn_get_dialpad_recording_shadow_measurement: { Args: { p_org_id: string; p_capture_id: string }; Returns: Json }
      fn_list_dialpad_recording_provider_window_candidates: { Args: { p_limit?: number; p_after_result_at?: string | null; p_after_capture_id?: string | null }; Returns: Json }
      fn_get_dialpad_recording_final_input: { Args: { p_org_id: string; p_capture_id: string; p_policy_version: string }; Returns: Json }
      fn_finalize_dialpad_recording_provider_window: { Args: { p_org_id: string; p_capture_id: string; p_policy_version: string; p_expected_input_digest: string }; Returns: Json }
      fn_get_dialpad_recording_provider_window_result: { Args: { p_org_id: string; p_rep_user_id: string; p_capture_id: string }; Returns: Json }
      fn_record_dialpad_event_process_failure: { Args: { p_event_id: string; p_sqlstate: string }; Returns: undefined }
      fn_get_rep_sms_context: { Args: { p_property_id: string }; Returns: Json }
      fn_set_rep_sms_enrollment: { Args: { p_org_id: string; p_user_id: string; p_enabled: boolean }; Returns: boolean }
      fn_set_rep_sms_sender: { Args: { p_org_id: string; p_user_id: string; p_provider: string; p_phone: string; p_provider_account_id?: string | null; p_provider_sender_id?: string | null; p_label: string; p_default: boolean; p_active: boolean }; Returns: string }
      fn_claim_authorize_rep_sms_obligation: { Args: { p_org_id: string; p_obligation_id: string; p_actor_id: string; p_composition: Json }; Returns: Json }
      fn_assert_rep_sms_obligation_dispatch: { Args: { p_obligation_id: string; p_claim_token: string; p_claim_generation: number; p_actor_id: string }; Returns: Json }
      fn_record_rep_sms_obligation_result: { Args: { p_obligation_id: string; p_claim_token: string; p_state: string; p_provider_message_id?: string | null; p_provider_status?: string | null; p_provider_error?: string | null; p_retry_at?: string | null; p_metadata?: Json }; Returns: Json }
      fn_record_rep_sms_delivery: { Args: { p_provider: string; p_provider_account_id: string; p_provider_message_id: string; p_state: string; p_provider_status?: string | null; p_provider_error?: string | null; p_metadata?: Json; p_org_id?: string | null; p_obligation_id?: string | null }; Returns: Json }
      fn_claim_rep_sms_delivery: { Args: { p_org_id: string; p_actor_id: string; p_submission_key: string; p_property_id: string; p_contact_id: string; p_sender_assignment_id: string; p_provider: string; p_provider_account_id: string; p_provider_sender_id: string; p_from_number: string; p_to_number: string; p_body: string; p_obligation_id?: string | null }; Returns: Json }
      fn_claim_rep_sms_delivery_with_composition: { Args: { p_org_id: string; p_actor_id: string; p_submission_key: string; p_property_id: string; p_contact_id: string; p_sender_assignment_id: string; p_provider: string; p_provider_account_id: string; p_provider_sender_id: string; p_from_number: string; p_to_number: string; p_body: string; p_composition: Json; p_obligation_id?: string | null }; Returns: Json }
      fn_get_rep_sms_delivery_draft: { Args: { p_property_id: string }; Returns: Json }
      fn_ack_rep_sms_delivery_draft: { Args: { p_org_id: string; p_actor_id: string; p_property_id: string; p_contact_id: string; p_submission_key: string }; Returns: Json }
      fn_mark_rep_sms_delivery_sending: { Args: { p_receipt_id: string; p_claim_token: string; p_claim_generation: number; p_message_id: string }; Returns: Json }
      fn_record_rep_sms_delivery_result: { Args: { p_receipt_id: string; p_claim_token: string; p_claim_generation: number; p_state: string; p_provider_message_id?: string | null; p_provider_status?: string | null; p_provider_error?: string | null }; Returns: Json }
      fn_record_rep_sms_delivery_ledger_callback: { Args: { p_provider: string; p_provider_account_id: string; p_provider_message_id: string; p_state: string; p_provider_status?: string | null; p_provider_error?: string | null; p_metadata?: Json; p_org_id?: string | null; p_receipt_id?: string | null }; Returns: Json }
      fn_schedule_webhook_event_reconciliation_retry: { Args: { p_provider: string; p_event_type: string; p_external_id: string; p_error_message: string; p_max_attempts?: number }; Returns: Json }
      fn_owner_correct_rep_sms_obligation: { Args: { p_obligation_id: string; p_action: string; p_reason: string }; Returns: Json }
      authorize_sequence_provider_attempt: {
        Args: {
          p_claim_id: string
          p_contact_id: string
          p_enrollment_id: string
          p_message_id: string
          p_phone: string
          p_property_id: string
          p_step_id: string
        }
        Returns: {
          attempt_outcome: string
          authorized: boolean
          reason: string | null
        }[]
      }
      is_possibly_submitted_sms: {
        Args: { p_metadata: Json; p_status: string }
        Returns: boolean
      }
      is_sendable_sender: {
        Args: { p_org_id: string; p_phone: string; p_provider: string }
        Returns: boolean
      }
      preview_sms_sender_conflicts: {
        Args: { p_org_id: string }
        Returns: {
          expected_sender: string | null
          kind: string
          message_id: string | null
          sender_phone: string | null
          seller_phone: string
        }[]
      }
      resolve_sms_sender: {
        Args: {
          p_allow_default?: boolean
          p_campaign_id?: string | null
          p_commitment_sender?: string | null
          p_org_id: string
          p_requested_sender?: string | null
          p_seller_phone: string
        }
        Returns: {
          sender_phone: string | null
          source: string | null
          status: string
        }[]
      }
      retry_sequence_step: {
        Args: { p_actor_user_id?: string | null; p_enrollment_id: string }
        Returns: {
          new_claim_id: string | null
          outcome: string
          step_index: number | null
        }[]
      }
      resume_sequence_enrollment: {
        Args: { p_actor_user_id?: string | null; p_enrollment_id: string; p_expected_pause_reason?: string | null }
        Returns: {
          next_run_at: string | null
          outcome: string
        }[]
      }
      retire_stale_sequence_claim: {
        Args: {
          p_claim_id: string
          p_enrollment_id: string
          p_stale_before: string
          p_step_id: string
        }
        Returns: { outcome: string }[]
      }
      cancel_sequence_enrollment: {
        Args: { p_actor_user_id?: string | null; p_enrollment_id: string }
        Returns: {
          actor_id: string | null
          attempt_outcome: string | null
          claim_active: boolean | null
          claim_id: string | null
          message_id: string | null
          outcome: string
        }[]
      }
      ack_sentry_anomaly: {
        Args: {
          p_signal_kind: string
          p_source_id: string
          p_claim_token: string
          p_delivered: boolean
        }
        Returns: boolean
      }
      allow_esign_canary_provider_dispatch: {
        Args: { p_org_id: string; p_request_id: string }
        Returns: boolean
      }
      list_unobserved_esign_sentry_anomalies: {
        Args: { p_limit?: number }
        Returns: {
          request_id: string
          state: Database["public"]["Enums"]["esign_delivery_state"]
        }[]
      }
      observe_sentry_anomaly: {
        Args: {
          p_signal_kind: string
          p_source_id: string
          p_is_active: boolean
          p_observed_at?: string
        }
        Returns: Json
      }
      fn_set_acquisition_designation: {
        Args: {
          p_enabled: boolean
          p_expected_enabled: boolean
          p_idempotency_key: string
          p_org_id: string
          p_user_id: string
        }
        Returns: Json
      }
      fn_set_acquisition_settings: {
        Args: {
          p_idempotency_key: string
          p_needs_sequence_owner_id: string
          p_org_id: string
          p_expected_settings_revision: number
        }
        Returns: Json
      }
      fn_list_my_leads_drip_scope: {
        Args: { p_org_id: string; p_member_id: string }
        Returns: {
          property_id: string
          stage: string
          in_drip: boolean
          replied_at: string | null
          search_text: string
          row_data: Json
        }[]
      }
      fn_ready_acquisition_offer: {
        Args: { p_input: Json }
        Returns: Json
      }
      fn_log_acquisition_offer: {
        Args: { p_input: Json }
        Returns: Json
      }
      fn_record_acquisition_contract: {
        Args: { p_input: Json }
        Returns: Json
      }
      fn_decline_acquisition_offer: {
        Args: { p_input: Json }
        Returns: Json
      }
      fn_handoff_acquisition_lead: {
        Args: { p_input: Json }
        Returns: Json
      }
      fn_archive_acquisition_contract: {
        Args: { p_input: Json }
        Returns: Json
      }
      fn_preview_acquisition_launch: {
        Args: { p_member_id: string; p_org_id: string }
        Returns: Json
      }
      fn_apply_acquisition_launch: {
        Args: {
          p_cohort_id: string
          p_expected_settings_revision: number
          p_idempotency_key: string
          p_member_id: string
          p_org_id: string
          p_preview_fingerprint: string
        }
        Returns: Json
      }
      fn_rollback_acquisition_launch: {
        Args: { p_cohort_id: string; p_idempotency_key: string; p_org_id: string }
        Returns: Json
      }
      claim_skip_trace_submission: {
        Args: {
          p_job_id: string
          p_org_id: string
          p_property_ids: string[]
          p_input_params: Json
          p_claim_time: string
          p_expected_heartbeat: string | null
        }
        Returns: { id: string; title: string | null; description: string | null }[]
      }
      search_global: {
        Args: { per_type?: number; q: string }
        Returns: {
          conversation_id: string
          entity_id: string
          entity_type: string
          matched_field: string
          property_id: string
          rank: number
          subtitle: string
          title: string
        }[]
      }
      search_prefix_tsquery: { Args: { q: string }; Returns: unknown }
      search_properties: {
        Args: { include_messages?: boolean; q: string }
        Returns: Database["public"]["Tables"]["properties"]["Row"][]
        SetofOptions: {
          from: "*"
          to: "properties"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      abandon_esign_template_draft: {
        Args: { p_actor_id: string; p_org_id: string; p_template_id: string }
        Returns: string
      }
      apply_esign_webhook_status_decision: {
        Args: {
          p_expected_status: Database["public"]["Enums"]["esign_request_status"]
          p_lead_event_payload: Json | null
          p_lead_event_type: string | null
          p_lease_id: string
          p_org_id: string
          p_provider_event_at: string
          p_receipt_id: string
          p_request_id: string
          p_requested_status: Database["public"]["Enums"]["esign_request_status"]
        }
        Returns: {
          outcome: string
          status: Database["public"]["Enums"]["esign_request_status"]
        }[]
      }
      apply_esign_email_bounce_delivery_decision: {
        Args: {
          p_expected_status: Database["public"]["Enums"]["esign_request_status"]
          p_lease_id: string
          p_org_id: string
          p_provider_event_at: string
          p_receipt_id: string
          p_request_id: string
        }
        Returns: {
          outcome: string
          status: Database["public"]["Enums"]["esign_request_status"]
        }[]
      }
      disconnect_org_esign_integration: {
        Args: { p_actor_id: string; p_org_id: string }
        Returns: {
          credentials_present: boolean
          disconnect_pending: boolean
          disconnected: boolean
          message: string
          sending_enabled: boolean
        }[]
      }
      attach_esign_template_provider_id: {
        Args: {
          p_actor_id: string
          p_org_id: string
          p_provider_template_id: string
          p_template_id: string
        }
        Returns: string
      }
      begin_esign_template_provider_create: {
        Args: {
          p_actor_id: string
          p_claim_token: string
          p_org_id: string
          p_source_id: string
          p_template_id: string
        }
        Returns: {
          created_by: string
          outcome: string
          provider_create_state: string
          template_id: string
        }[]
      }
      begin_definitive_esign_template_provider_create_retry: {
        Args: {
          p_actor_id: string
          p_org_id: string
          p_source_id: string
          p_template_id: string
        }
        Returns: {
          claim_token: string
          created_by: string
          outcome: string
          provider_account_id: string
          provider_create_state: string
          provider_template_id: string | null
          template_id: string
        }[]
      }
      claim_esign_request_void: {
        Args: {
          p_claim_token: string
          p_org_id: string
          p_request_id: string
        }
        Returns: {
          outcome: string
          provider_request_id: string | null
        }[]
      }
      claim_esign_bounced_signer_email_update: {
        Args: {
          p_actor_id: string
          p_claim_token: string
          p_email_address: string
          p_org_id: string
          p_request_id: string
          p_signer_id: string
        }
        Returns: {
          outcome: string
          provider_request_id: string | null
          provider_signature_id: string | null
          signer_name: string | null
          signer_order: number | null
          signer_role: string | null
        }[]
      }
      claim_esign_signer_reminder: {
        Args: {
          p_claim_token: string
          p_org_id: string
          p_request_id: string
          p_signer_id: string
        }
        Returns: {
          outcome: string
          provider_request_id: string | null
          provider_signature_id: string | null
          signer_email: string | null
          signer_name: string | null
        }[]
      }
      claim_esign_template_provider_create: {
        Args: {
          p_actor_id: string
          p_org_id: string
          p_source_id: string
          p_template_id: string
        }
        Returns: {
          claim_token: string | null
          created_by: string
          outcome: string
          provider_account_id: string | null
          provider_create_state: string
          provider_template_id: string | null
          template_id: string
        }[]
      }
      claim_esign_webhook_receipt: {
        Args: {
          p_callback_consumer_id: string
          p_event_fingerprint: string
          p_event_hash: string
          p_event_type: string
          p_lease_id: string
          p_org_id: string
          p_payload_hash: string
          p_provider_event_at: string | null
          p_received_at: string
          p_related_signature_id: string | null
          p_safe_event_data: Json
          p_sign_request_id: string | null
          p_stale_after_seconds: number
        }
        Returns: {
          lease_id: string | null
          outcome: string
          receipt_id: string
        }[]
      }
      claim_verified_esign_webhook_receipt: {
        Args: {
          p_callback_consumer_id: string
          p_event_fingerprint: string
          p_event_hash: string
          p_event_type: string
          p_lease_id: string
          p_org_id: string
          p_payload_hash: string
          p_provider_event_at: string | null
          p_received_at: string
          p_related_signature_id: string | null
          p_safe_event_data: Json
          p_sign_request_id: string | null
          p_stale_after?: string
        }
        Returns: {
          lease_id: string | null
          outcome: string
          receipt_id: string
        }[]
      }
      claim_unattached_esign_template_source_cleanup: {
        Args: {
          p_actor_id: string
          p_org_id: string
          p_source_id: string
          p_storage_path: string
        }
        Returns: {
          cleanup_claimed_at: string | null
          cleanup_state: string
          cleanup_token: string | null
          created_by: string
          outcome: string
          source_id: string
        }[]
      }
      complete_esign_template_provider_create: {
        Args: {
          p_actor_id: string
          p_claim_token: string
          p_org_id: string
          p_provider_template_id: string
          p_source_id: string
          p_template_id: string
        }
        Returns: {
          created_by: string
          outcome: string
          provider_template_id: string
          template_id: string
        }[]
      }
      complete_esign_webhook_receipt: {
        Args: {
          p_lease_id: string
          p_receipt_id: string
          p_safe_code?: string | null
          p_status: string
        }
        Returns: undefined
      }
      complete_unattached_esign_template_source_cleanup: {
        Args: {
          p_actor_id: string
          p_cleanup_token: string
          p_org_id: string
          p_outcome: string
          p_safe_code: string | null
          p_source_id: string
          p_storage_path: string
        }
        Returns: {
          cleanup_state: string
          created_by: string
          outcome: string
          source_id: string
        }[]
      }
      consume_esign_template_source_draft: {
        Args: {
          p_actor_id: string
          p_document_type: string
          p_name: string
          p_org_id: string
          p_seller_role: string
          p_signer_roles: Json
          p_source_id: string
        }
        Returns: {
          outcome: string
          template_id: string
        }[]
      }
      create_esign_request: {
        Args: {
          p_actor_id: string
          p_merge_value_snapshot: Json
          p_org_id: string
          p_payload_hash: string
          p_property_id: string
          p_retry_of_request_id: string | null
          p_send_intent_id: string
          p_signer_snapshot: Json
          p_template_id: string
        }
        Returns: {
          blocker_code: string | null
          created_at: string | null
          delivery_state:
            Database["public"]["Enums"]["esign_delivery_state"] | null
          id: string | null
          merge_value_snapshot: Json
          org_id: string
          outcome: Database["public"]["Enums"]["esign_request_claim_outcome"]
          payload_hash: string
          property_id: string
          retry_of_request_id: string | null
          send_intent_id: string
          signer_snapshot: Json
          status: Database["public"]["Enums"]["esign_request_status"] | null
          template_id: string
          test_mode: boolean
        }[]
      }
      create_esign_template_draft: {
        Args: {
          p_actor_id: string
          p_document_type: string
          p_name: string
          p_org_id: string
          p_seller_role: string
          p_signer_roles: Json
          p_source_id: string
        }
        Returns: string
      }
      create_esign_template_duplicate_draft: {
        Args: {
          p_actor_id: string
          p_name: string
          p_org_id: string
          p_source_template_id: string
        }
        Returns: string
      }
      create_esign_template_edit_revision: {
        Args: {
          p_actor_id: string
          p_org_id: string
          p_source_id: string
          p_source_template_id: string
        }
        Returns: string
      }
      delete_org_esign_integration: {
        Args: { p_actor_id: string; p_org_id: string }
        Returns: undefined
      }
      esign_is_active_org_owner: {
        Args: { p_org_id: string }
        Returns: boolean
      }
      esign_merge_fields_are_valid: {
        Args: { p_fields: string[] }
        Returns: boolean
      }
      esign_request_payload_is_valid: {
        Args: {
          p_merge_values: Json
          p_signers: Json
          p_template_roles: Json
        }
        Returns: boolean
      }
      esign_require_active_owner: {
        Args: { p_actor_id: string; p_org_id: string }
        Returns: undefined
      }
      attach_esign_request_provider_delivery: {
        Args: {
          p_evidence: Json
          p_org_id: string
          p_provider_request_id: string
          p_request_id: string
          p_resolution_source: string
        }
        Returns: undefined
      }
      esign_safe_event_data_is_valid: {
        Args: { p_data: Json }
        Returns: boolean
      }
      esign_signer_roles_are_valid: {
        Args: { p_roles: Json; p_seller_role: string }
        Returns: boolean
      }
      esign_staging_path_is_valid: {
        Args: { p_path: string }
        Returns: boolean
      }
      esign_staging_upload_is_reserved: {
        Args: { p_path: string }
        Returns: boolean
      }
      esign_template_is_available: {
        Args: { p_org_id: string; p_template_id: string }
        Returns: boolean
      }
      esign_website_template_metadata_is_valid: {
        Args: {
          p_metadata: Json
          p_provider_account_id: string
          p_provider_template_id: string
        }
        Returns: boolean
      }
      esign_storage_org_id: {
        Args: { p_path: string }
        Returns: string
      }
      finalize_esign_request_void: {
        Args: { p_claim_token: string; p_org_id: string; p_request_id: string }
        Returns: string
      }
      finalize_esign_bounced_signer_email_update: {
        Args: {
          p_claim_token: string
          p_org_id: string
          p_provider_signature_id: string
          p_request_id: string
          p_signer_id: string
        }
        Returns: string
      }
      finalize_esign_signer_reminder: {
        Args: {
          p_claim_token: string
          p_org_id: string
          p_request_id: string
          p_signer_id: string
        }
        Returns: string
      }
      finalize_esign_template: {
        Args: {
          p_actor_id: string
          p_org_id: string
          p_provider_merge_field_names: string[]
          p_provider_signer_roles: Json
          p_provider_template_id: string
          p_seller_role: string
          p_template_id: string
        }
        Returns: string
      }
      publish_esign_template_edit_revision: {
        Args: {
          p_actor_id: string
          p_expected_source_provider_template_id: string
          p_org_id: string
          p_provider_merge_field_names: string[]
          p_provider_signer_roles: Json
          p_revision_provider_template_id: string
          p_revision_template_id: string
          p_seller_role: string
          p_source_template_id: string
        }
        Returns: string
      }
      find_esign_webhook_request: {
        Args: { p_org_id: string; p_sign_request_id: string }
        Returns: {
          id: string
          org_id: string
          property_id: string
          signed_pdf_path: string | null
          status: Database["public"]["Enums"]["esign_request_status"]
          test_mode: boolean
          template_title: string
        }[]
      }
      get_org_esign_credentials: {
        Args: { p_key: string; p_org_id: string }
        Returns: {
          api_key: string
          callback_secret_hash: string
          client_id: string
          provider_account_id: string
          sending_enabled: boolean
          test_mode: boolean
        }[]
      }
      get_latest_esign_requests_for_properties: {
        Args: { p_org_id: string; p_property_ids: string[] }
        Returns: {
          created_at: string
          id: string
          org_id: string
          property_id: string
          status: Database["public"]["Enums"]["esign_request_status"]
        }[]
      }
      link_esign_signed_artifact: {
        Args: {
          p_content_type: string
          p_lead_event_payload: Json
          p_lead_event_type: string
          p_lead_file_id: string
          p_lease_id: string
          p_org_id: string
          p_receipt_id: string
          p_request_id: string
          p_size_bytes: number
          p_storage_bucket: string
          p_storage_path: string
        }
        Returns: {
          lead_file_id: string
          outcome: string
        }[]
      }
      mark_dropbox_website_esign_template_unavailable: {
        Args: {
          p_actor_id: string
          p_org_id: string
          p_reason: string
          p_template_id: string
        }
        Returns: undefined
      }
      reconcile_esign_completed_signed_artifact: {
        Args: {
          p_content_type: string
          p_lead_event_payload: Json
          p_lead_event_type: string
          p_lead_file_id: string
          p_org_id: string
          p_request_id: string
          p_size_bytes: number
          p_storage_bucket: string
          p_storage_path: string
        }
        Returns: {
          lead_file_id: string
          outcome: string
        }[]
      }
      list_pending_esign_template_provider_creates: {
        Args: { p_actor_id: string; p_org_id: string }
        Returns: {
          created_at: string
          created_by: string
          name: string
          provider_create_claimed_at: string | null
          provider_create_error_code: string | null
          provider_create_invocation_started_at: string | null
          provider_create_state: string
          source_id: string
          template_id: string
        }[]
      }
      list_retryable_esign_template_provider_creates: {
        Args: { p_actor_id: string; p_org_id: string }
        Returns: {
          created_at: string
          created_by: string
          name: string
          source_id: string
          template_id: string
        }[]
      }
      list_pending_esign_template_source_uploads: {
        Args: { p_actor_id: string; p_org_id: string }
        Returns: {
          cleanup_attempted_at: string | null
          cleanup_claimed_at: string | null
          cleanup_error_code: string | null
          cleanup_state: string
          content_type: string
          created_at: string
          created_by: string
          prepared_at: string
          source_filename: string
          source_id: string
          source_sha256: string
          source_size_bytes: number
          storage_bucket: string
          storage_path: string
          verification_state: string
          verified_at: string | null
        }[]
      }
      mark_esign_request_send_outcome: {
        Args: {
          p_delivery_state: Database["public"]["Enums"]["esign_delivery_state"]
          p_error_message: string | null
          p_org_id: string
          p_request_id: string
        }
        Returns: undefined
      }
      mark_esign_template_provider_create_unknown: {
        Args: {
          p_actor_id: string
          p_claim_token: string
          p_error_code: string
          p_org_id: string
          p_source_id: string
          p_template_id: string
        }
        Returns: {
          created_by: string
          outcome: string
          template_id: string
        }[]
      }
      record_definitive_esign_template_provider_create_failure: {
        Args: {
          p_actor_id: string
          p_claim_token: string
          p_error_code: string
          p_org_id: string
          p_source_id: string
          p_template_id: string
        }
        Returns: {
          created_by: string
          outcome: string
          template_id: string
        }[]
      }
      mark_stale_esign_template_provider_create_unknown: {
        Args: {
          p_actor_id: string
          p_org_id: string
          p_source_id: string
          p_template_id: string
        }
        Returns: {
          created_by: string
          outcome: string
          provider_create_state: string
          template_id: string
        }[]
      }
      prepare_esign_template_source_upload: {
        Args: {
          p_actor_id: string
          p_content_type: string
          p_org_id: string
          p_source_filename: string
          p_source_id: string
          p_source_sha256: string
          p_source_size_bytes: number
        }
        Returns: {
          outcome: string
          source_id: string
          storage_bucket: string
          storage_path: string
          verification_state: string
        }[]
      }
      reconcile_esign_request_delivery: {
        Args: {
          p_details_url: string | null
          p_org_id: string
          p_provider_request_id: string
          p_provider_signatures: Json
          p_request_id: string
        }
        Returns: undefined
      }
      resolve_esign_send_unknown_not_sent: {
        Args: {
          p_actor_id: string | null
          p_error_message: string
          p_evidence: Json
          p_org_id: string
          p_request_id: string
          p_resolution_source: string
        }
        Returns: undefined
      }
      repair_esign_provider_plan_required_send: {
        Args: { p_org_id: string; p_request_id: string }
        Returns: string
      }
      reconcile_esign_reminder_callback: {
        Args: {
          p_lease_id: string
          p_org_id: string
          p_provider_event_at: string
          p_provider_signature_id: string
          p_receipt_id: string
          p_request_id: string
        }
        Returns: {
          outcome: string
        }[]
      }
      reconcile_esign_webhook_provider_signers: {
        Args: {
          p_lease_id: string
          p_org_id: string
          p_provider_event_at: string
          p_provider_signatures?: Json
          p_receipt_id: string
          p_request_id: string
          p_signed_provider_signature_id?: string | null
        }
        Returns: {
          outcome: string
        }[]
      }
      reconcile_unknown_esign_template_provider_create: {
        Args: {
          p_actor_id: string
          p_org_id: string
          p_provider_template_id: string
          p_source_id: string
          p_template_id: string
        }
        Returns: {
          created_by: string
          outcome: string
          provider_template_id: string
          template_id: string
        }[]
      }
      record_esign_template_source_cleanup: {
        Args: {
          p_actor_id: string
          p_error_code: string | null
          p_org_id: string
          p_outcome: string
          p_storage_path: string
          p_template_id: string
        }
        Returns: string
      }
      record_verified_esign_template_source: {
        Args: {
          p_actor_id: string
          p_content_type: string
          p_org_id: string
          p_source_filename: string
          p_source_id: string
          p_source_sha256: string
          p_source_size_bytes: number
          p_storage_path: string
        }
        Returns: string
      }
      release_esign_request_void: {
        Args: { p_claim_token: string; p_org_id: string; p_request_id: string }
        Returns: string
      }
      release_esign_bounced_signer_email_update: {
        Args: {
          p_claim_token: string
          p_org_id: string
          p_request_id: string
          p_signer_id: string
        }
        Returns: string
      }
      release_esign_signer_reminder: {
        Args: {
          p_claim_token: string
          p_org_id: string
          p_request_id: string
          p_signer_id: string
        }
        Returns: string
      }
      release_esign_template_provider_create_claim: {
        Args: {
          p_actor_id: string
          p_claim_token: string
          p_org_id: string
          p_source_id: string
          p_template_id: string
        }
        Returns: {
          created_by: string
          outcome: string
          template_id: string
        }[]
      }
      register_dropbox_website_esign_template: {
        Args: {
          p_actor_id: string
          p_document_type: string
          p_name: string
          p_org_id: string
          p_provider_account_id: string
          p_provider_metadata: Json
          p_provider_template_id: string
        }
        Returns: {
          outcome: string
          template_id: string
        }[]
      }
      reserve_esign_live_send: {
        Args: {
          p_org_id: string
          p_provider_remaining: number
          p_request_id: string
        }
        Returns: string
      }
      set_campaign_sender_paused: {
        Args: { p_campaign_id: string; p_paused: boolean; p_phone: string }
        Returns: {
            campaign_id: string
            created_at: string
            org_id: string
            paused_at: string | null
            phone_e164: string
            position: number
            provider: string
          }
      }
      soft_delete_esign_template: {
        Args: {
          p_actor_id: string
          p_confirm_recent_sends: boolean
          p_org_id: string
          p_template_id: string
        }
        Returns: {
          outcome: string
          recent_send_count: number
        }[]
      }
      set_org_esign_sending_enabled: {
        Args: { p_actor_id: string; p_enabled: boolean; p_org_id: string }
        Returns: undefined
      }
      set_org_esign_test_mode: {
        Args: { p_actor_id: string; p_org_id: string; p_test_mode: boolean }
        Returns: undefined
      }
      upsert_org_esign_integration: {
        Args: {
          p_actor_id: string
          p_api_key: string
          p_api_key_last_four: string
          p_callback_secret_hash: string
          p_client_id: string
          p_key: string
          p_org_id: string
          p_provider_account_id: string
        }
        Returns: undefined
      }
      verify_esign_template_source_upload: {
        Args: {
          p_actor_id: string
          p_observed_content_type: string
          p_observed_sha256: string
          p_observed_size_bytes: number
          p_org_id: string
          p_source_id: string
          p_storage_path: string
        }
        Returns: {
          outcome: string
          source_id: string
          verification_state: string
        }[]
      }
      // Hand-patched 2026-09-21 for migration
      // 20261008140900_jev_decision_context_gaps.sql — added
      // p_expected_revision (root review of 8361775a, gap 2).
      fn_apply_ai_disposition_with_review: {
        Args: {
          p_ai_reason: string
          p_conversation_id: string
          p_disposition: string
          p_expected_revision: number | null
          p_property_id: string
          p_source_inbound_message_id: string
          p_wrong_scope?: string | null
        }
        Returns: Json
      }
      fn_confirm_ai_disposition_review: {
        Args: { p_review_id: string }
        Returns: Json
      }
      // Hand-patched 2026-10-07 for migration
      // 20261008144100_suppression_recovery_db_truth.sql (replaces the
      // 20261008144000 signature; backed-ness is computed in the database).
      fn_merge_suppression_incomplete_pointer: {
        Args: {
          p_hint_id?: string | null
          p_ids: string[]
          p_property_id: string
          p_timeout_prefixes?: string[]
        }
        Returns: {
          dropped_ids: string[]
          kept_timeout: boolean
          merged_ids: string[]
          reason: string
        }[]
      }
      // Same migration: service_role-only; clears the suppression hold only
      // when nothing is outstanding, under the property row lock.
      fn_clear_suppression_hold_if_resolved: {
        Args: { p_property_id: string }
        Returns: { cleared: boolean; outstanding_ids: string[] }[]
      }
      // Same migration: internal ledger-state helper (service_role-only).
      fn_suppression_ledger_state: {
        Args: { p_property_id: string }
        Returns: {
          ledger_failed: boolean
          resolved: boolean
          review_id: string
        }[]
      }
      // Hand-patched 2026-09-20, same caveat as sms_classification_runs above.
      fn_accept_ai_disposition_review: {
        Args: { p_classification_run_id: string; p_review_id: string }
        Returns: Json
      }
      // Hand-patched 2026-09-21 for migration
      // 20261008140900_jev_decision_context_gaps.sql — added
      // p_expected_revision (root review of 8361775a, gap 2).
      // Hand-patched 2026-09-21 for migration
      // 20261008142600_jev_deferred_review_classification_run_id.sql —
      // added p_classification_run_id (Astra production blocker 3).
      fn_propose_ai_dnc_suppression_review: {
        Args: {
          p_ai_reason: string
          p_classification_run_id: string
          p_conversation_id: string
          p_expected_revision: number
          p_property_id: string
          p_source_inbound_message_id: string
          p_wrong_scope?: string | null
        }
        Returns: Json
      }
      // Hand-inserted 2026-09-21 for migration
      // 20261008140400_jev_deferred_disposition_proposal.sql — extends
      // dnc's Option-B deferred-write pattern above to
      // wrong_number/not_interested/opted_out (root final-review P1 #1).
      // Hand-patched 2026-09-21 for migration
      // 20261008140900_jev_decision_context_gaps.sql — added
      // p_expected_revision (root review of 8361775a, gap 2).
      // Hand-patched 2026-09-21 for migration
      // 20261008142600_jev_deferred_review_classification_run_id.sql —
      // added p_classification_run_id (Astra production blocker 3).
      fn_propose_deferred_ai_disposition_review: {
        Args: {
          p_ai_reason: string
          p_classification_run_id: string
          p_conversation_id: string
          p_disposition: string
          p_expected_revision: number
          p_property_id: string
          p_source_inbound_message_id: string
        }
        Returns: Json
      }
      // Hand-inserted 2026-09-20 for migration
      // 20261008140000_jev_outcome_thresholds.sql — unlike the
      // sms_classification_runs caveat above, this block IS a verbatim
      // excerpt of a real `supabase gen types typescript --local` run
      // against a fully-migrated disposable local Postgres (colima was
      // resolvable this session); safe to trust as authoritative until
      // the next full regen supersedes it.
      fn_reserve_ai_send: {
        Args: {
          p_conversation_id: string
          p_holder: string
          p_inbound_message_id: string | null
          p_lease_seconds: number
        }
        Returns: boolean
      }
      // Hand-added for migration 20261008250000_luna_suggestions.sql.
      fn_luna_suggestion_stats: {
        Args: { p_org_id: string; p_window_days: number }
        Returns: {
          outcome: string
          shown: number
          accepted: number
          rejected: number
          agreed_manually: number
          open: number
        }[]
      }
      fn_resolve_hold: {
        Args: {
          p_org_id: string
          p_property_id: string
          p_user_id: string
          p_action: string
          p_reason?: string | null
          p_seen_through?: string | null
          p_flag_reason?: string | null
          p_flag_at?: string | null
        }
        Returns: Json
      }
      fn_renew_ai_send: {
        Args: { p_conversation_id: string; p_holder: string; p_lease_seconds: number }
        Returns: boolean
      }
      fn_release_ai_send: {
        Args: { p_conversation_id: string; p_holder: string }
        Returns: boolean
      }
      pipeline_runs_latest_for_properties: {
        Args: { p_org_id: string; p_property_ids: string[] }
        Returns: Database["public"]["Tables"]["pipeline_runs"]["Row"][]
      }
      // Hand-inserted 2026-10-08 for migration
      // 20261008310000_auto_reply_templates.sql (Messages v2 Phase 4).
      fn_set_template_auto_send_approval: {
        Args: {
          p_approved: boolean
          p_expected_content?: string | null
          p_template_id: string
        }
        Returns: Json
      }
      fn_set_auto_reply_template: {
        Args: {
          p_active?: boolean
          p_delete?: boolean
          p_mapping_id?: string | null
          p_org_id: string
          p_outcome: string
          p_priority?: number
          p_reply_intent: string | null
          p_template_id: string | null
        }
        Returns: Json
      }
      fn_undo_jev_action: {
        Args: { p_undo_id: string }
        Returns: Json
      }
      fn_set_jev_outcome_threshold: {
        Args: {
          p_automation_enabled?: boolean
          p_expected_version: number
          p_idempotency_key: string
          p_min_confidence: number
          p_org_id: string
          p_outcome: string
        }
        Returns: Json
      }
      // Hand-inserted 2026-09-20 for migration
      // 20261008140100_jev_lead_decisions.sql — same verbatim-excerpt
      // provenance as fn_set_jev_outcome_threshold above.
      // Hand-patched 2026-09-21 for migration
      // 20261008140600_jev_lead_decision_threshold_version.sql — added
      // p_threshold_version (root final-review P2).
      // Hand-patched 2026-09-21 for migration
      // 20261008140900_jev_decision_context_gaps.sql — added
      // p_expected_revision (root review of 8361775a, gap 2).
      fn_propose_jev_lead_decision: {
        Args: {
          p_classification_run_id: string
          p_conversation_id: string
          p_expected_revision: number
          // Hand-widened from the generator's plain `number`: the SQL
          // parameters accept NULL (e.g. missing/invalid native
          // confidence, or dnc/unclear having no threshold at all), and
          // dispatch.ts genuinely needs to pass null in those cases.
          p_native_confidence: number | null
          p_outcome: string
          p_property_id: string
          p_source_inbound_message_id: string
          p_threshold_at_decision: number | null
          p_threshold_version: number | null
        }
        Returns: Json
      }
      // Hand-patched 2026-09-21 for migration
      // 20261008140900_jev_decision_context_gaps.sql — added
      // p_expected_revision (root review of 8361775a, gap 2).
      fn_auto_apply_jev_lead_decision: {
        Args: {
          p_classification_run_id: string
          p_conversation_id: string
          p_expected_revision: number
          // Hand-widened from the generator's plain `number`: the SQL
          // parameters accept NULL (e.g. missing/invalid native
          // confidence, or dnc/unclear having no threshold at all), and
          // dispatch.ts genuinely needs to pass null in those cases.
          p_native_confidence: number | null
          p_outcome: string
          p_property_id: string
          p_source_inbound_message_id: string
          p_threshold_at_decision: number | null
          p_threshold_version: number | null
        }
        Returns: Json
      }
      // Hand-inserted 2026-09-21 for migration
      // 20261008141300_jev_automatic_classification_active_access_rpc.sql
      // (root review of edbd7bfe, jev-root-round13-review.md, finding 1).
      fn_update_jev_automatic_classification: {
        Args: { p_config_id: string; p_enabled: boolean }
        Returns: Json
      }
      fn_set_nurture_auto_drip: {
        Args: {
          p_check_in_60_sequence_id: string
          p_config_id: string
          p_enabled: boolean
          p_hot_book_appointment_sequence_id: string
          p_listed_not_selling_sequence_id: string
          p_maybe_later_sequence_id: string
        }
        Returns: Json
      }
      fn_confirm_jev_lead_decision: {
        Args: { p_decision_id: string }
        Returns: Json
      }
      // Hand-inserted 2026-09-21 for migration
      // 20261008140500_jev_classifier_event_resolution.sql (root
      // final-review P1 #3: give classifier_event rows an actionable
      // human-resolution path).
      fn_promote_classifier_event_to_decision: {
        Args: { p_classification_run_id: string }
        Returns: Json
      }
      fn_correct_jev_lead_decision: {
        Args: {
          p_corrected_outcome: string
          p_decision_id: string
          p_reason: string
        }
        Returns: Json
      }
      // Hand-inserted 2026-09-21 for migration
      // 20261008140200_jev_ai_disposition_review_correction.sql — same
      // verbatim-excerpt provenance as the jev_lead_decisions functions above.
      fn_correct_ai_disposition_review: {
        Args: {
          p_corrected_disposition: string
          p_reason: string
          p_review_id: string
        }
        Returns: Json
      }
      // Hand-inserted 2026-09-21 for migration
      // 20261008140300_jev_review_taxonomy_and_marking.sql — same
      // verbatim-excerpt provenance as the functions above.
      fn_mark_ai_disposition_review_reviewed: {
        Args: { p_review_id: string }
        Returns: Json
      }
      fn_mark_jev_lead_decision_reviewed: {
        Args: { p_decision_id: string }
        Returns: Json
      }
      // Hand-inserted 2026-09-21 for migration
      // 20261008140700_jev_correction_atomic_apply.sql — root review of
      // 02b0ad73 (jev-root-correction-race.md) found the prior
      // fn_begin_*/fn_record_* split was NOT atomic (a PostgREST RPC
      // releases its lock the instant it returns; the separate sanctioned
      // TS op ran in its own transaction with a fresh-read CAS that
      // couldn't see what fn_begin_* had observed). Replaced by a single
      // atomic validate+write+audit RPC per source; fn_begin_*/
      // fn_record_* are dropped, not left in place unused.
      fn_apply_and_record_ai_disposition_review_correction: {
        Args: {
          p_corrected_disposition: string
          p_reason: string
          p_review_id: string
        }
        Returns: Json
      }
      fn_apply_and_record_jev_lead_decision_correction: {
        Args: {
          p_corrected_outcome: string
          p_decision_id: string
          p_reason: string
        }
        Returns: Json
      }
      jitter_claim_dialer_batch: {
        Args: {
          p_batch_id: string
          p_external_id: string
          p_org_id: string
          p_request_hash: string
          p_session_id: string
        }
        Returns: Json
      }
      jitter_patch_dialer_batch_item: {
        Args: {
          p_claim_generation: number
          p_external_id: string
          p_item_id: string
          p_org_id: string
          p_request_hash: string
          p_session_id: string
          p_status: string
        }
        Returns: Json
      }
      jitter_upsert_call_recording: {
        Args: {
          p_call_activity_id: string
          p_duration_seconds: number | null
          p_error_code: string | null
          p_error_message: string | null
          p_external_id: string
          p_org_id: string
          p_request_hash: string
          p_status: string
          p_storage_path: string | null
        }
        Returns: Json
      }
      jitter_upsert_call_transcript: {
        Args: {
          p_call_activity_id: string
          p_error_code: string | null
          p_error_message: string | null
          p_external_id: string
          p_language: string | null
          p_org_id: string
          p_request_hash: string
          p_status: string
          p_summary: string | null
          p_summary_error_code: string | null
          p_summary_error_message: string | null
          p_summary_status: string
          p_text: string | null
        }
        Returns: Json
      }
      jitter_writeback_call_activity: {
        Args: {
          p_attempt_id: string
          p_body: Json
          p_callback_assignee_id: string | null
          p_external_id: string
          p_org_id: string
          p_request_hash: string
        }
        Returns: Json
      }
      assert_appointment_task_dnc_unlocked: {
        Args: { p_task_id: string }
        Returns: undefined
      }
      assert_contact_dnc_unlocked: {
        Args: { p_contact_id: string }
        Returns: undefined
      }
      assert_property_dnc_unlocked: {
        Args: { p_property_id: string }
        Returns: undefined
      }
      sms_inbox_thread_snapshot: {
        Args: { p_cutoff: string }
        Returns: Json
      }
      sms_inbox_thread_page_snapshot: {
        Args: {
          p_assignee_id?: string | null
          p_cutoff: string
          p_filter?: string
          p_hide_noise?: boolean
          p_include_thread_id?: string | null
          p_limit?: number
          p_offset?: number
          p_search?: string | null
        }
        Returns: Json
      }
      resolve_sms_conversation_org: {
        Args: { p_conversation_id: string }
        Returns: string
      }
      claim_paid_property_enrichment: {
        Args: { p_org_id: string; p_property_id: string }
        Returns: boolean
      }
      claim_authorized_cass_job_start: {
        Args: {
          p_claim_token: string | null
          p_job_id: string
          p_org_id: string
        }
        Returns: string
      }
      claim_cass_property_lookup: {
        Args: {
          p_job_id: string
          p_org_id: string
          p_property_id: string
          p_provider_id: string
        }
        Returns: {
          action: string
          error_message: string
          outcome: string
          result_payload: Json
        }[]
      }
      claim_csv_import_retry: {
        Args: { p_job_id: string }
        Returns: boolean
      }
      claim_csv_import_line_type_lookup: {
        Args: {
          p_job_id: string
          p_org_id: string
          p_phone_e164: string
        }
        Returns: {
          action: string
          line_type: string
          outcome: string
        }[]
      }
      complete_csv_import_line_type_lookup: {
        Args: {
          p_job_id: string
          p_last_error?: string | null
          p_line_type: string
          p_org_id: string
          p_outcome: string
          p_phone_e164: string
          p_provider_http_status?: number | null
          p_state: string
        }
        Returns: undefined
      }
      create_authorized_cass_job: {
        Args: {
          p_auto_start: boolean
          p_blocked_reason: string | null
          p_created_by: string | null
          p_org_id: string
          p_parent_job_id: string | null
          p_property_ids: string[]
          p_purpose: string
          p_related_import_id: string | null
          p_request_key: string
          p_source_job_id: string | null
        }
        Returns: {
          claim_token: string
          created: boolean
          job_id: string
          job_status: string
        }[]
      }
      create_skip_trace_retry_job: {
        Args: { p_parent_job_id: string; p_property_ids: string[] }
        Returns: {
          created: boolean
          job_id: string
        }[]
      }
      complete_cass_property_lookup: {
        Args: {
          p_error_message: string | null
          p_job_id: string
          p_org_id: string
          p_outcome: string | null
          p_property_id: string
          p_result_payload: Json | null
          p_state: string
        }
        Returns: boolean
      }
      fail_authorized_cass_job_start: {
        Args: {
          p_claim_token: string
          p_job_id: string
          p_message: string
          p_org_id: string
        }
        Returns: boolean
      }
      checkpoint_csv_import_property_outcome: {
        Args: {
          p_csv_import_id: string
          p_existing_patch?: Json
          p_existing_property_id?: string | null
          p_job_id: string
          p_org_id: string
          p_property: Json
          p_source_row_index: number
        }
        Returns: {
          compliance_locked: boolean
          original_outcome: string
          property_id: string
        }[]
      }
      upsert_dealmachine_property_contact: {
        Args: {
          p_contact: Json
          p_org_id: string
          p_property_id: string
          p_source_attributes: Json
          p_source_identity: string
          p_source_position: number
        }
        Returns: string
      }
      upsert_assigns_property_contact: {
        Args: {
          p_contact: Json
          p_org_id: string
          p_property_id: string
          p_source_attributes: Json
          p_source_identity: string
          p_source_position: number
        }
        Returns: string
      }
      capture_sendillo_sms_health_snapshot: {
        Args: { p_captured_at?: string }
        Returns: {
          captured_at: string
          payload: Json
        }[]
      }
      compute_sendillo_sms_health: { Args: never; Returns: Json }
      upsert_skip_trace_credit_snapshot: {
        Args: { p_captured_at: string; p_credits: number }
        Returns: boolean
      }
      campaign_kpis: {
        Args: { p_campaign_id: string }
        Returns: {
          attempted: number
          audience: number
          delivered: number
          delivered_rate: number
          failed: number
          failed_rate: number
          opt_out_rate: number
          opted_out: number
          replied: number
          reply_rate: number
        }[]
      }
      count_phone_coverage_stats: {
        Args: never
        Returns: {
          denominator: number
          numerator: number
        }[]
      }
      dashboard_summary: { Args: never; Returns: Json }
      fail_csv_import_workflow: {
        Args: {
          p_csv_import_id: string
          p_job_id: string
          p_message: string
          p_org_id: string
        }
        Returns: Json
      }
      record_csv_import_consents: {
        Args: { p_job_id: string; p_org_id: string }
        Returns: number
      }
      get_leads_board_page: {
        Args: {
          p_assignee_id: string | null
          p_attention: string | null
          p_cursor_due_at: string | null
          p_cursor_id: string | null
          p_day_end: string
          p_day_start: string
          p_hot_only: boolean
          p_limit: number
          p_motivation: string
          p_no_active_sequence: boolean
          p_search_tokens: string[]
          p_skip_traced: boolean | null
          p_status: string
          p_unassigned: boolean
          p_urgency: string
        }
        Returns: {
          rows: Json
          snapshot_generation: string
          total_count: number
        }[]
      }
      get_leads_board_urgency_counts: {
        Args: {
          p_assignee_id: string | null
          p_attention: string | null
          p_day_end: string
          p_day_start: string
          p_hot_only: boolean
          p_motivation: string
          p_no_active_sequence: boolean
          p_search_tokens: string[]
          p_skip_traced: boolean | null
          p_unassigned: boolean
        }
        Returns: {
          all_count: number
          no_action_count: number
          overdue_count: number
          scheduled_count: number
          today_count: number
        }[]
      }
      get_leads_board_stage_counts: {
        Args: never
        Returns: {
          status: string
          total_count: number
        }[]
      }
      set_lead_next_action: {
        Args: {
          p_due_at: string
          p_idempotency_key: string
          p_property_id: string
        }
        Returns: {
          assignee_id: string
          created_at: string
          created_by: string
          due_at: string
          id: string
          org_id: string
          related_property_id: string
          status: string
          title: string
          type: string
          was_created: boolean
        }[]
      }
      save_unverified_lead_phone: {
        Args: {
          p_contact_id?: string | null
          p_email?: string | null
          p_first_name?: string | null
          p_last_name?: string | null
          p_org_id: string
          p_phone: string
        }
        Returns: {
          contact_id: string
          outcome: string
          phone_slot: number | null
        }[]
      }
      outbound_sms_metrics: {
        Args: {
          p_campaign_id?: string | null
          p_day_end?: string | null
          p_day_start?: string | null
          p_now?: string | null
          p_org_id?: string | null
        }
        Returns: {
          delivered: number
          delivered_without_sent_at_today: number
          due_queued: number
          failed: number
          failed_after_handoff: number
          failed_today: number
          handed_off_via_sent_at_today: number
          last_scheduled_for: string | null
          next_scheduled_for: string | null
          outbound_rows: number
          paused: number
          pending: number
          queued: number
          sent: number
        }[]
      }
      delete_contact: {
        Args: { p_contact_id: string; p_reason: string }
        Returns: undefined
      }
      create_promote_leads_job: {
        Args: {
          p_idempotency_key: string
          p_org: string
          p_property_ids: string[]
        }
        Returns: Json
      }
      fail_promote_leads_item: {
        Args: { p_error: string; p_item_key: string; p_job: string }
        Returns: Json
      }
      fail_promote_leads_workflow_start: {
        Args: { p_error: string; p_job: string }
        Returns: Json
      }
      fail_promote_leads_workflow: {
        Args: { p_claim_token: string; p_error: string; p_job: string }
        Returns: Json
      }
      process_promote_leads_item: {
        Args: { p_item_key: string; p_job: string }
        Returns: Json
      }
      promote_leads_recompute_job: {
        Args: { p_job: string }
        Returns: Json
      }
      retry_promote_leads_job: {
        Args: { p_idempotency_key: string; p_parent_job: string }
        Returns: Json
      }
      delete_oauth_tokens: {
        Args: { p_provider: string; p_user_id: string }
        Returns: undefined
      }
      approve_slack_channel: { Args: { p_approved_by: string; p_channel_id: string; p_installation_id: string; p_org_id: string; p_sharing_policy_acknowledged: boolean }; Returns: string }
      list_slack_preview_installations: { Args: { p_org_id: string; p_user_id: string }; Returns: { account_linked: boolean; app_id: string; installation_id: string; installation_version: number; org_id: string; policy_enabled: boolean; policy_mode: string; status: string; team_name: string | null }[] }
      set_slack_preview_policy: { Args: { p_enabled: boolean; p_installation_id: string; p_org_id: string; p_owner_id: string }; Returns: { mode: string; policy_revision: number }[] }
      claim_slack_unfurl_jobs: { Args: { p_claim_token: string; p_lease_seconds: number; p_limit: number; p_now: string }; Returns: Database["public"]["Tables"]["slack_unfurl_jobs"]["Row"][] }
      cleanup_slack_unfurl_data: { Args: { p_cutoff: string }; Returns: number }
      consume_slack_oauth_nonce: { Args: { p_nonce_hash: string; p_org_id: string; p_user_id: string }; Returns: boolean }
      create_slack_oauth_nonce: { Args: { p_expires_at: string; p_nonce_hash: string; p_org_id: string; p_return_path: string | null; p_user_id: string }; Returns: undefined }
      enqueue_slack_unfurl_event: { Args: { p_app_id: string; p_channel_id: string | null; p_denial_code?: string | null; p_event_id: string; p_event_time: string | null; p_event_type: string; p_installation_id: string | null; p_installation_version: number | null; p_message_ts: string | null; p_org_id: string | null; p_poster_slack_user_id: string | null; p_team_id: string; p_url_keys: string[] }; Returns: { accepted: boolean; duplicate: boolean; job_id: string | null }[] }
      guard_slack_unfurl_dispatch: { Args: { p_channel_id: string; p_claim_token: string; p_installation_id: string; p_installation_version: number; p_job_id: string; p_org_id: string; p_poster_slack_user_id: string }; Returns: boolean }
      finish_slack_unfurl_job: { Args: { p_claim_token: string; p_error_code?: string | null; p_job_id: string; p_status: string }; Returns: boolean }
      get_voicemail_drop_reached_attempt_facts: { Args: { p_org_id: string; p_property_id: string }; Returns: { call_activity_id: string; occurred_at: string }[] }
      get_slack_preview_attempt_facts: { Args: { p_org_id: string; p_property_id: string }; Returns: { latest_attempt_id: string | null; latest_attempt_occurred_at: string | null; latest_attempt_outcome: string | null; reached_call_id: string | null; reached_call_occurred_at: string | null }[] }
      get_slack_installation: { Args: { p_app_id: string; p_key: string; p_org_id: string; p_team_id: string }; Returns: { app_id: string; bot_token: string; bot_user_id: string; installation_id: string; installation_version: number; org_id: string; scopes: string[]; status: string; team_id: string; team_name: string | null }[] }
      revoke_slack_channel_approval: { Args: { p_app_id: string; p_channel_id: string; p_reason: string; p_team_id: string }; Returns: number }
      revoke_slack_account_links: { Args: { p_app_id: string; p_reason: string; p_slack_user_ids: string[]; p_team_id: string }; Returns: number }
      revoke_slack_installation: { Args: { p_app_id: string; p_reason: string; p_team_id: string }; Returns: number }
      revoke_slack_installation_generation: { Args: { p_app_id: string; p_installation_id: string; p_installation_version: number; p_reason: string; p_team_id: string }; Returns: number }
      reschedule_slack_unfurl_job: { Args: { p_claim_token: string; p_error_code: string; p_job_id: string; p_next_attempt_at: string }; Returns: boolean }
      process_slack_lifecycle_event: { Args: { p_action: string; p_app_id: string; p_channel_id: string | null; p_event_id: string; p_event_time: string | null; p_event_type: string; p_slack_user_ids: string[]; p_team_id: string }; Returns: boolean }
      release_slack_unfurl_job_claim: { Args: { p_claim_token: string; p_job_id: string }; Returns: boolean }
      upsert_slack_account_link: { Args: { p_installation_id: string; p_org_id: string; p_slack_user_id: string; p_user_id: string }; Returns: string }
      upsert_slack_installation_and_account_link: { Args: { p_app_id: string; p_bot_token: string; p_bot_user_id: string; p_installed_by: string; p_key: string; p_org_id: string; p_scopes: string[]; p_slack_user_id: string; p_team_id: string; p_team_name: string | null; p_user_id: string }; Returns: { account_link_id: string; installation_id: string; installation_version: number }[] }
      upsert_slack_installation: { Args: { p_app_id: string; p_bot_token: string; p_bot_user_id: string; p_installed_by: string; p_key: string; p_org_id: string; p_scopes: string[]; p_team_id: string; p_team_name: string | null }; Returns: { installation_id: string; installation_version: number }[] }
      get_oauth_token: {
        Args: {
          p_key: string
          p_provider: string
          p_token_type: string
          p_user_id: string
        }
        Returns: {
          access_token: string
          access_token_expires_at: string
          external_account_id: string
          refresh_token: string
          scopes: string[]
        }[]
      }
      hugo_apply_access: {
        Args: {
          p_access_expires_at: string | null
          p_config: Json
          p_email: string
          p_operation_id: string
          p_role: string
          p_status: string
        }
        Returns: Json
      }
      hugo_preflight_access_operation: {
        Args: {
          p_access_expires_at: string | null
          p_config: Json
          p_email: string
          p_operation_id: string
          p_role: string
          p_status: string
        }
        Returns: Json
      }
      hugo_record_identity_provision_failure: {
        Args: {
          p_access_expires_at: string | null
          p_config: Json
          p_email: string
          p_operation_id: string
          p_role: string
          p_status: string
        }
        Returns: Json
      }
      hugo_delete_identity: {
        Args: { p_email: string; p_operation_id: string }
        Returns: Json
      }
      hugo_inspect_access: {
        Args: { p_email: string }
        Returns: Json
      }
      hugo_list_access: {
        Args: Record<PropertyKey, never>
        Returns: {
          access_expires_at: string | null
          app_user_id: string
          config: Json
          email: string
          has_durable_activity: boolean
          role: string
          status: string
        }[]
      }
      hugo_prepare_pristine_delete: {
        Args: { p_email: string; p_operation_id: string }
        Returns: Json
      }
      ensure_sms_conversation_id: {
        Args: { p_contact_id: string; p_property_id: string | null }
        Returns: string
      }
      merge_duplicate_properties: {
        Args: { keeper_id: string; loser_id: string }
        Returns: undefined
      }
      persist_campaign_delivery_settings: {
        Args: {
          p_campaign_id: string
          p_from_address: string
          p_org_id: string
          p_provider: string
          p_provider_campaign_id?: string | null
          p_provider_campaign_name?: string | null
          p_sender_number: string
        }
        Returns: undefined
      }
      sms_thread_candidate_properties: {
        Args: { p_business_phone?: string | null; p_contact_id: string }
        Returns: {
          conversation_id: string | null
          latest_at: string
          property_id: string
        }[]
      }
      increment_sms_inbound_intent_duplicate: {
        Args: { p_intent_id: string; p_last_provider_message_id: string }
        Returns: undefined
      }
      reset_tenant_tables: { Args: never; Returns: undefined }
      upsert_oauth_token: {
        Args: {
          p_access: string
          p_account: string
          p_expires_at: string
          p_key: string
          p_provider: string
          p_refresh: string
          p_scopes: string[]
          p_token_type: string
          p_user_id: string
        }
        Returns: undefined
      }
    }
    Enums: {
      esign_delivery_state:
        "sending" | "sent" | "send_unknown" | "email_bounced" | "failed"
      esign_request_claim_outcome:
        "created" | "existing_same_payload" | "intent_conflict" | "blocked"
      esign_request_status:
        "awaiting" | "viewed" | "signed" | "declined" | "voided" | "error"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      esign_delivery_state: [
        "sending",
        "sent",
        "send_unknown",
        "email_bounced",
        "failed",
      ],
      esign_request_claim_outcome: [
        "created",
        "existing_same_payload",
        "intent_conflict",
        "blocked",
      ],
      esign_request_status: [
        "awaiting",
        "viewed",
        "signed",
        "declined",
        "voided",
        "error",
      ],
    },
  },
} as const
