import { LeadCompsSection } from "./lead-comps-section";
import { DncRetryNotice } from "@/components/leads/dnc-retry-notice";
import { isDncSuppressionIncomplete } from "@/lib/leads/dnc-suppression";
import { LeadRepSmsComposer } from "./rep-sms-composer";
import Link from "next/link";
import { myLeadsHref } from "@/lib/my-leads/links";
import { MY_LEAD_ROW_REASON_COPY } from "@/lib/my-leads/row-reasons";
import { LogFollowUpProvider, LogFollowUpTrigger } from "./log-follow-up-button";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { ChevronLeft, ChevronRight, ExternalLink } from "lucide-react";

import { BookAppointmentPopover } from "@/components/appointments/book-appointment-popover";
import { SoftphoneLeadButton } from "@/components/softphone/softphone-lead-button";
import type { SoftphoneLead } from "@/components/softphone/softphone-provider";
import { Page } from "@/components/page";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { getCallerMemberships } from "@/lib/auth/memberships";
import { teamMemberPrimaryLabel } from "@/lib/auth/team-member";
import { loadOrgTeamMembers } from "@/lib/auth/team-roster";
import {
  leadDetailCollection,
  shouldRestrictMessagesAndLeadsBoard,
} from "@/lib/auth/surface-access";
import { leadNoticeMessage } from "@/lib/leads/notices";
import { createClient } from "@/lib/supabase/server";
import { loadIntegrationPrefs } from "@/lib/integrations/prefs";
import {
  computeConsentState,
  getConsentStateStrict,
  type ConsentState,
} from "@/lib/messaging/consent";
import { isEstablishedSenderEnabled } from "@/lib/messaging/established-sender";
import { isSmsPhoneSuppressed } from "@/lib/messaging/opt-out-phone";
import { getMessagingProvider } from "@/lib/messaging/registry";
import { loadAutomaticSender } from "@/lib/messaging/send";
import { formatPhoneDisplay } from "@/lib/phone-format";
import {
  selectBestSmsPhone,
  selectSmsPhoneByNumber,
} from "@/lib/messaging/sms-phone";
import { findLatestAuthoritativeSmsRoute } from "@/lib/messages/sms-parties";
import { canShowCallButton } from "@/lib/dialer/eligibility";
import { zillowUrl } from "@/lib/utils/zillow-url";
import {
  CASS_STATUS_LABELS,
  LEAD_SOURCE_LABELS,
  OUTREACH_DISPOSITION_LABELS,
  PROPERTY_STATUS_LABELS,
  systemLabel,
} from "@/lib/presentation/system-labels";

import {
  getPropertyNeighbors,
  markMessagesReadForProperty,
  type DetailedLead,
  type PropertyStatus,
} from "../actions";

import { listTemplates } from "../../templates/actions";
import { loadTemplateVars } from "@/lib/sequences/template-vars";
import { resolveEffectiveHomeownerContactId } from "@/lib/leads/effective-homeowner";
import { renderTemplate } from "@/lib/templates/render";
import { AiAttentionBanner } from "./ai-attention-banner";
import { AiResponderToggle } from "./ai-responder-toggle";
import { SkipTraceToggle } from "./skip-trace-toggle";
import { SkipTraceButton } from "./skip-trace-button";
import { CassWidget } from "./cass-widget";
import { DeleteLeadButton } from "./delete-lead-button";
import { InlineReply } from "./inline-reply";
import { latestInboundMessageId } from "@/lib/messaging/inbound-stamp";
import { LeadAssigneeWidget } from "./assignee-widget";
import { LeadDripCard, LeadOutcomeProvider, LeadOutcomeSection } from "./lead-outcome-section";
import { NO_ACTIVE_DRIP, toOutcomeBarDrip } from "./lead-outcome-drip";
import { listDripProgress } from "@/lib/sequences/drip-progress";
import { LeadMotivationWidget } from "./motivation-widget";
import { LeadStatusWidget } from "./status-widget";
import type { CallActivityRollupRow } from "./lead-call-summary";
import {
  LeadAppointmentsSection,
  type LeadAppointmentRow,
} from "./lead-appointments-section";
import { loadLeadAppointmentHistory } from "./lead-appointments-actions";
import { AssignmentEpisodeHistory } from "./assignment-episode-history";
import { getAcquisitionDetail } from "@/lib/my-leads/queries";
import {
  LEAD_APPOINTMENT_COLUMNS,
  isLeadOrgOwner,
} from "@/lib/leads/lead-appointments";
import { deriveLeadSmsPresentation } from "./lead-detail-state";
import { LeadIdentityActions } from "./lead-identity-actions";
import { LeadLoadFailure } from "./lead-load-failure";
import { LeadTaskWidget } from "./lead-task-widget";
import { NextActionCard, type LeadNextTask } from "./next-action-card";
import { SmsEntryPointGate } from "./sms-channel-restriction";
import { SmsComposer } from "./sms-composer";
import { TagsSection } from "./tags-section";
import type { MotivationLevel } from "../actions";
import type { TagRow } from "../tags-actions";
import type { Database } from "@/lib/supabase/types";
import { LeadMediaHero } from "./lead-media-hero";
import { LeadMediaImageSlot } from "./lead-media-image-slot";
import {loadLeadAcquisitionHistory} from "./acquisition-history-actions";
import { LeadActivityTimeline } from "./lead-activity";
import { LockedNormaCalls } from "./norma-calls";
import {
  fetchNormaCalls,
  normaRecordingOrigin,
  type NormaCallsResult,
} from "@/lib/norma/switchboard-calls";
import {
  VOICEMAIL_DROP_TIMELINE_COLUMNS,
  visibleVoicemailDrops,
  type VoicemailDropTimelineRow,
} from "@/lib/sequences/voicemail-drop-step-config";
import type { LeadEvent } from "./lead-events";
import { AddNoteComposer } from "./notes-feed";
import { HaveNormaCallButton } from "./have-norma-call-button";
import { LeadPhoneNumbers } from "./lead-phone-numbers";
import { NormaQueueChip, type NormaQueueChipEntry } from "./norma-queue-chip";
import {
  NORMA_REQUEST_VIEW_COLUMNS,
  findLastCompletedNormaRequest,
  findOpenNormaRequest,
  type NormaRequestView,
} from "@/lib/norma/view";
import { SendForSignature } from "./send-for-signature";
import { MultiHouseBadge } from "@/components/leads/multi-house-badge";
import { loadLeadOwnerHouses } from "./lead-owner-houses";
import { ContractsCard } from "./contracts-card";
import { LeadFilesCard } from "./lead-files-card";
import { LeadCalculationsSection } from "./lead-calculations-section";
import { loadLeadEsignPageModel } from "./lead-esign-bindings";
import { loadAfterReadAcknowledgement } from "./lead-detail-loading";
import {
  downloadLeadFileAction,
  confirmContractNotSentAction,
  fixSignerEmailAndResendContractAction,
  loadLeadEsignPreflightAction,
  remindContractAction,
  retryContractAction,
  sendContractAction,
  viewContractAction,
  voidContractAction,
} from "./lead-esign-actions";

// Server Actions in this segment must outlive the four-minute provider abort
// plus the outcome write that makes an interrupted send safely retryable.
export const maxDuration = 300;

type MessageRow = Database["public"]["Tables"]["messages"]["Row"];
type LeadNoteRow = Database["public"]["Tables"]["lead_notes"]["Row"];

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const supabase = await createClient();
  const { data } = await supabase
    .from("properties")
    .select("address, city, state")
    .eq("id", id)
    .maybeSingle();
  const title = data
    ? `${data.address}${data.city ? `, ${data.city}` : ""} · Sandra CRM`
    : "Lead · Sandra CRM";
  return { title };
}

export default async function LeadDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams?: Promise<{ notice?: string }>;
}) {
  const { id } = await params;
  const warning = leadNoticeMessage((await searchParams)?.notice);
  const supabase = await createClient();
  const callerMemberships = await getCallerMemberships();
  const isAcquisitionMember = shouldRestrictMessagesAndLeadsBoard(
    callerMemberships,
  );
  const { data, error } = await supabase
    .from("properties")
    .select(
      `*,
       homeowner:contacts!properties_homeowner_contact_id_fkey(
         *,
         homeowner_details!homeowner_details_contact_org_fkey(*)
       ),
       agent:contacts!properties_agent_contact_id_fkey(
         *,
         agent_details!agent_details_contact_org_fkey(*)
       )`,
    )
    .eq("id", id)
    .maybeSingle();

  if (error) {
    const collection = leadDetailCollection(isAcquisitionMember);
    console.error("[leads] detail fetch failed", {
      message: error.message,
      code: error.code,
    });
    return (
      <Page>
        <PageHeader
          breadcrumb={[
            { label: "Workspace" },
            { label: collection.label, href: collection.href },
            { label: "Error" },
          ]}
          title="Lead"
        />
        <LeadLoadFailure
          title="Lead details did not load"
          detail="Sandra could not retrieve this record. This is a load failure, not an empty lead."
        />
      </Page>
    );
  }

  if (!data) {
    notFound();
  }

  const lead = data as DetailedLead;
  // Switchboard trusts Sandra's token, not the viewer, so this must stay below
  // the RLS-scoped lookup above. It never rejects.
  const normaCallsPromise = fetchNormaCalls(lead.id);
  // True when the shown homeowner is a fallback (no stored homeowner_contact_id): numbers cannot be changed then.
  let homeownerIsFallback = false;
  if (!lead.homeowner) {
    // Newer imports link people only through property_contacts; fall back to
    // whoever texted in, else the first linked person, so the lead is workable.
    const fallbackContactId = await resolveEffectiveHomeownerContactId(supabase, {
      propertyId: lead.id,
      homeownerContactId: null,
    }).catch((fallbackError: unknown) => {
      console.error("[leads] homeowner fallback failed", fallbackError);
      return null;
    });
    if (fallbackContactId) {
      const { data: fallbackHomeowner, error: fallbackHomeownerError } = await supabase
        .from("contacts")
        .select("*, homeowner_details!homeowner_details_contact_org_fkey(*)")
        .eq("id", fallbackContactId)
        .maybeSingle();
      if (fallbackHomeownerError) {
        console.error("[leads] homeowner fallback contact read failed", {
          message: fallbackHomeownerError.message,
          code: fallbackHomeownerError.code,
        });
      }
      lead.homeowner = (fallbackHomeowner as DetailedLead["homeowner"]) ?? null;
      homeownerIsFallback = lead.homeowner !== null;
    }
  }
  // One request-captured instant keeps every appointment action boundary
  // stable between server render and client hydration.
  // eslint-disable-next-line react-hooks/purity -- this async Server Component intentionally serializes one request instant to the client
  const requestNowMs = Date.now();
  if (lead.is_dnc_locked) {
    const lockedMode = lead.status === "prospect" ? "prospect" : "lead";
    const [{ prevId, nextId }, dncRetryNeeded, normaCalls] = await Promise.all([
      getPropertyNeighbors(id, lockedMode),
      loadDncRetryNeeded(supabase, lead),
      normaCallsPromise,
    ]);
    return (
      <LockedDncPropertyDetail
        lead={lead}
        dncRetryNeeded={dncRetryNeeded}
        normaCalls={normaCalls}
        prevId={prevId}
        nextId={nextId}
        mode={lockedMode}
        isAcquisitionMember={isAcquisitionMember}
      />
    );
  }
  const collection = leadDetailCollection(
    isAcquisitionMember,
    // Non-Acquisitions prospect details historically return to Leads. The
    // stage-aware destination remains for the locked DNC detail below.
    isAcquisitionMember && lead.status === "prospect" ? "prospect" : "lead",
  );
  const training = lead.is_training;
  const acquisitionHistoryPromise = loadLeadAcquisitionHistory(lead.id);
  // Training leads intentionally bypass the e-sign model. Keep this branch
  // synchronous from the caller's point of view while allowing normal leads
  // to fetch their model alongside the rest of the detail reads.
  const esignPromise: Promise<Awaited<ReturnType<typeof loadLeadEsignPageModel>>> = training
    ? Promise.resolve({ blockers: ["sending_disabled"], contracts: [], files: [], contractsError: null, filesError: null })
    : loadLeadEsignPageModel(lead.id);
  const homeownerSmsChoice = selectBestSmsPhone(lead.homeowner);
  const homeownerSmsPhone = homeownerSmsChoice?.phone ?? null;
  const homeownerContactId = lead.homeowner?.id ?? null;
  const detailSoftphoneLead: SoftphoneLead = {
    id: lead.id,
    contactId: homeownerContactId,
    firstName: lead.homeowner?.first_name ?? "homeowner",
    name:
      lead.homeowner?.contact_type === "entity"
        ? (lead.homeowner.entity_name ?? "Unknown homeowner")
        : [lead.homeowner?.first_name, lead.homeowner?.last_name]
            .filter(Boolean)
            .join(" ") || "Unknown homeowner",
    address: lead.address,
    state: lead.state,
    phones: [
      lead.homeowner?.phone_1,
      lead.homeowner?.phone_2,
      lead.homeowner?.phone_3,
    ].filter((phone): phone is string => Boolean(phone)),
    dncLocked: lead.is_dnc_locked,
    contactDnc: lead.homeowner?.do_not_contact ?? false,
    callable: canShowCallButton({
      property: {
        id: lead.id,
        state: lead.state,
        is_dnc_locked: lead.is_dnc_locked,
      },
      contact: lead.homeowner
        ? {
            id: lead.homeowner.id,
            phone_1: lead.homeowner.phone_1,
            phone_2: lead.homeowner.phone_2,
            phone_3: lead.homeowner.phone_3,
            do_not_contact: lead.homeowner.do_not_contact,
            sms_opted_out: lead.homeowner.sms_opted_out,
          }
        : null,
    }),
  };

  // Consent and phone-level suppression are separate existing read models.
  // Load both so the page does not infer "OK to text" from the mere presence
  // of a phone number or conflate a channel opt-out with permanent DNC.
  const smsConsentEventsPromise = homeownerContactId
    ? Promise.resolve(
        supabase
        .from("consent_events")
        .select("event_type, occurred_at")
        .eq("contact_id", homeownerContactId)
        .eq("channel", "sms")
        .order("occurred_at", { ascending: false })
        .limit(20),
      )
    : Promise.resolve({ data: [], error: null });
  const smsPhoneSuppressionPromise = homeownerSmsPhone
    ? isSmsPhoneSuppressed(supabase, homeownerSmsPhone, lead.org_id)
        .then((value) => ({ ok: true as const, value }))
        .catch(() => ({ ok: false as const, value: null }))
    : Promise.resolve({ ok: true as const, value: false });

  // One source for both the nearest dated commitment and the Appointments
  // section. Querying only appointments made a lead with an existing callback
  // look as though it had no next action.
  const openWorkPromise = supabase
    .from("tasks")
    .select("id, title, due_at, end_at, assignee_id, type")
    .eq("related_property_id", lead.id)
    .eq("status", "open")
    .order("due_at", { ascending: true });

  // Every appointment and callback for the lead, across statuses. Open and
  // snoozed work is small and shown in full; finished work is paged.
  const liveAppointmentsPromise = supabase
    .from("tasks")
    .select(LEAD_APPOINTMENT_COLUMNS)
    .eq("related_property_id", lead.id)
    .in("type", ["appointment", "callback", "follow_up"])
    .in("status", ["open", "snoozed"])
    .order("due_at", { ascending: true });
  const appointmentHistoryPromise = loadLeadAppointmentHistory(lead.id);
  // Assignment episodes are only reachable through the My Leads detail RPC,
  // which rejects unassigned leads, non-owner viewers of other reps' leads,
  // DNC-locked leads and orgs without My Leads. Any failure just hides the list.
  const assignmentEpisodesPromise = lead.assigned_user_id
    ? getAcquisitionDetail({
        memberId: lead.assigned_user_id,
        propertyId: lead.id,
        group: "history",
      })
        .then((detail) => detail.groups.history?.rows ?? null)
        .catch(() => null)
    : Promise.resolve(null);

  const neighborsPromise = getPropertyNeighbors(
    id,
    lead.status === "prospect" ? "prospect" : "lead",
  );

  // Current user — for "me" labeling in assignee + note-author displays.
  const sessionUserResultPromise = supabase.auth.getUser();
  const sessionUserPromise = sessionUserResultPromise.then(
    ({ data: { user } }) => user,
  );

  // "Owns N houses" and the viewer's timezone need the session user, but
  // their work can begin as soon as auth resolves instead of waiting for the
  // other detail reads below.
  const homeownerHousesPromise = sessionUserPromise.then((sessionUser) =>
    loadLeadOwnerHouses(supabase, {
      orgId: lead.org_id,
      viewerId: sessionUser?.id ?? null,
      contactId: lead.homeowner?.id ?? null,
    }),
  );
  const viewerPrefsPromise = sessionUserPromise.then((sessionUser) =>
    sessionUser
      ? loadIntegrationPrefs(supabase, sessionUser.id)
      : null,
  );

  // Outcome bar: hidden for Acquisitions members (no Messages access) and
  // contacts flagged do-not-contact. A failed drip read is "unknown", never "none".
  const showOutcomeBar =
    !isAcquisitionMember && !lead.homeowner?.do_not_contact;
  const outcomePromise = showOutcomeBar
    ? (async () => {
        let outcomeDrip = NO_ACTIVE_DRIP;
        let outcomeDripUnknown = false;
        try {
          const [progress] = await listDripProgress(supabase, [lead.id]);
          outcomeDrip = toOutcomeBarDrip(progress);
        } catch (error) {
          console.error("[leads] drip progress read failed for outcome bar", {
            message: error instanceof Error ? error.message : String(error),
          });
          outcomeDripUnknown = true;
        }
        return { outcomeDrip, outcomeDripUnknown };
      })()
    : Promise.resolve({ outcomeDrip: NO_ACTIVE_DRIP, outcomeDripUnknown: false });

  // Notes, events, Norma state, tags, calls, templates, and the roster are
  // independent of one another. Build every lazy Supabase query before the
  // Promise.all so thenables are assimilated and their rejections observed.
  const notesPromise = supabase
    .from("lead_notes")
    .select("*")
    .eq("property_id", lead.id)
    .order("created_at", { ascending: false })
    .limit(200);
  const leadEventsPromise = supabase
    .from("lead_events")
    .select(
      "id, property_id, actor_type, actor_id, event_type, payload, created_at",
    )
    .eq("property_id", lead.id)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(200);
  // Read-only voicemail drop log (RLS: org members). A read failure only
  // hides drops from the timeline.
  const voicemailDropsPromise = Promise.resolve(
    supabase
      .from("voicemail_drops")
      .select(VOICEMAIL_DROP_TIMELINE_COLUMNS)
      .eq("property_id", lead.id)
      .order("created_at", { ascending: false })
      .limit(50),
  )
    .then(({ data, error }) => (error ? [] : visibleVoicemailDrops((data ?? []) as VoicemailDropTimelineRow[])))
    .catch(() => [] as VoicemailDropTimelineRow[]);
  const normaRequestsPromise = supabase
    .from("norma_call_requests")
    .select(NORMA_REQUEST_VIEW_COLUMNS)
    .eq("property_id", lead.id)
    .order("created_at", { ascending: false })
    .limit(20);

  type LooseTable = {
    select: (columns: string, options?: { count: "exact"; head: true }) => LooseTable;
    eq: (column: string, value: string) => LooseTable;
    order: (column: string, options: { ascending: boolean }) => LooseTable;
    limit: (n: number) => PromiseLike<{ data: unknown; count?: number | null }> & LooseTable;
  };
  const looseFrom = (table: string) => (supabase as unknown as { from: (t: string) => LooseTable }).from(table);
  const normaQueuePromise = (async () => {
    let normaQueueEntry: NormaQueueChipEntry | null = null;
    let normaQueueReassignment: { kind: string; status: string } | null = null;
    try {
      const { data: queueRows } = await looseFrom("norma_queue_entries")
        .select("id, status, pause_reason, next_attempt_at, display_tz")
        .eq("property_id", lead.id)
        .order("created_at", { ascending: false })
        .limit(1);
      const queueRow = ((queueRows ?? []) as Array<{ id: string; status: string; pause_reason: string | null; next_attempt_at: string | null; display_tz: string | null }>)[0];
      if (queueRow) {
        const { count } = await looseFrom("norma_queue_attempts").select("id", { count: "exact", head: true }).eq("entry_id", queueRow.id).limit(1);
        normaQueueEntry = {
          id: queueRow.id,
          status: queueRow.status,
          pauseReason: queueRow.pause_reason,
          nextAttemptAt: queueRow.next_attempt_at,
          displayTz: queueRow.display_tz,
          attemptCount: count ?? 0,
        };
      }
      const { data: reassignRows } = await looseFrom("norma_followup_reassignments")
        .select("kind, status")
        .eq("property_id", lead.id)
        .eq("status", "open")
        .limit(1);
      const reassignRow = ((reassignRows ?? []) as Array<{ kind: string; status: string }>)[0];
      if (reassignRow) normaQueueReassignment = { kind: reassignRow.kind, status: reassignRow.status };
    } catch {
      normaQueueEntry = null;
    }
    return { normaQueueEntry, normaQueueReassignment };
  })();

  const tagsPromise = supabase
    .from("property_tags")
    .select(
      "tags!property_tags_tag_id_fkey(id, name, color, category, system_managed)",
    )
    .eq("property_id", lead.id);

  const usersPromise = loadOrgTeamMembers(lead.org_id, {
    includeInactiveMembers: true,
    historicalAssigneeIds: lead.assigned_user_id
      ? [lead.assigned_user_id]
      : [],
    allowMissingIdentityLabels: true,
  }).catch(() => []);

  // Fetch the newest bounded window from each call subgroup, then merge the
  // exact logical top 20 after both reads settle.
  const callSelection =
    "id, created_at, started_at, outcome, disposition, recording_status, provider_recording_url, transcript_status, summary_status, jitter_attempt_id, jitter_session_id, provider, call_recordings(*), call_transcripts(*)";
  const callRowsPromise = Promise.all([
    supabase
      .from("call_activities")
      .select(callSelection)
      .eq("property_id", lead.id)
      .not("started_at", "is", null)
      .order("started_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(20),
    supabase
      .from("call_activities")
      .select(callSelection)
      .eq("property_id", lead.id)
      .is("started_at", null)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(20),
  ]);

  const templatesPromise = listTemplates();
  const templateOptionsPromise = templatesPromise.then(async (templatesResult) => {
    if (!templatesResult.ok || templatesResult.data.length === 0) return [];
    const vars = await loadTemplateVars(supabase, {
      propertyId: lead.id,
      contactId: homeownerContactId,
    });
    return templatesResult.data.map((t) => ({
      id: t.id,
      name: t.name,
      body: renderTemplate(t.content, vars),
    }));
  });

  const coreReadsPromise = Promise.all([
    acquisitionHistoryPromise,
    esignPromise,
    neighborsPromise,
    sessionUserPromise,
    openWorkPromise,
    liveAppointmentsPromise,
    appointmentHistoryPromise,
    assignmentEpisodesPromise,
    smsConsentEventsPromise,
    smsPhoneSuppressionPromise,
    outcomePromise,
    notesPromise,
    leadEventsPromise,
    normaRequestsPromise,
    normaQueuePromise,
    tagsPromise,
    usersPromise,
    callRowsPromise,
    templateOptionsPromise,
    homeownerHousesPromise,
    viewerPrefsPromise,
  ]);

  const {
    independent: settledCoreReads,
    snapshot: [
      { data: threadRaw, error: threadError },
      { data: latestInboundSender },
    ],
  } = await loadAfterReadAcknowledgement(
    coreReadsPromise,
    // Opening a lead acknowledges unread inbound SMS before the bounded
    // thread snapshot is read. Awaiting prevents the client from missing a
    // fast Realtime UPDATE and indefinitely rendering an already-read row as
    // unread.
    async () => {
      const result = await markMessagesReadForProperty(lead.id);
      if (!result.ok) {
        console.error("[leads] mark messages read failed", {
          code: result.error.code,
        });
      }
      return result;
    },
    async () => {
      // Fetch existing SMS thread — messages linked either to the property
      // directly or to the homeowner (catches inbound that lands pre-linkage).
      const orFilter = homeownerContactId
        ? `property_id.eq.${lead.id},and(contact_id.eq.${homeownerContactId},property_id.is.null)`
        : `property_id.eq.${lead.id}`;
      const threadPromise = supabase
        .from("messages")
        .select("*")
        .or(orFilter)
        // Fetch the newest bounded window first. Ordering oldest-first before
        // LIMIT silently returns the first 200 messages ever sent and hides
        // the live end of long-running conversations.
        .order("created_at", { ascending: false })
        .limit(200);
      const latestInboundSenderPromise = (() => {
        let query = supabase
          .from("messages")
          .select("to_address")
          .eq("channel", "sms")
          .eq("direction", "inbound")
          .eq("property_id", lead.id)
          .not("to_address", "is", null)
          .order("created_at", { ascending: false })
          .limit(1);
        if (lead.homeowner?.id) {
          query = query.eq("contact_id", lead.homeowner.id);
        }
        return query.maybeSingle();
      })();
      return Promise.all([threadPromise, latestInboundSenderPromise]);
    },
  );
  const initialMessages = [...((threadRaw ?? []) as MessageRow[])].reverse();
  // Leads with no prior inbound message have no "sticky" sender to reply
  // from. Fall back to the configured provider's default number (e.g.
  // Sendillo's single SENDILLO_FROM_NUMBER) so the composer and inline
  // reply box have a real, sendable number instead of "—" — and so the
  // manual send doesn't fail with "No sticky sending number found" for
  // providers (like Sendillo) that participate in sender-inventory
  // validation and therefore skip the server-side default fallback for
  // manual sends without an explicit `from`. Best-effort only: a
  // misconfigured provider must not break the lead page.
  let providerDefaultFromNumber: string | null = null;
  try {
    providerDefaultFromNumber =
      getMessagingProvider()?.getDefaultFromNumber?.() ?? null;
  } catch {
    providerDefaultFromNumber = null;
  }
  const preferredFromNumber =
    latestInboundSender?.to_address ??
    [...initialMessages]
      .reverse()
      .find(
        (message) =>
          message.direction === "inbound" &&
          message.to_address &&
          (!lead.homeowner?.id || message.contact_id === lead.homeowner.id) &&
          message.property_id === lead.id,
      )?.to_address ??
    providerDefaultFromNumber ??
    null;

  // An existing thread's customer and business numbers are one route. Pick
  // both from the same newest homeowner SMS row so a lead with multiple saved
  // phones cannot accidentally reply from sender B to customer phone A.
  const latestHomeownerSmsRoute =
    findLatestAuthoritativeSmsRoute(
      initialMessages.filter(
        (message) =>
          message.channel === "sms" &&
          Boolean(homeownerContactId) &&
          message.contact_id === homeownerContactId &&
          message.property_id === lead.id,
      ),
    )?.parties ?? null;
  const inlineRoutePhoneChoice = latestHomeownerSmsRoute
    ? selectSmsPhoneByNumber(
        lead.homeowner,
        latestHomeownerSmsRoute.customerPhone,
      )
    : null;
  const newestInboundMessageId = latestInboundMessageId(
    initialMessages.filter((message) => message.property_id === lead.id),
  );
  const inlineReplyPhone = latestHomeownerSmsRoute
    ? inlineRoutePhoneChoice?.lineType === "landline"
      ? null
      : (inlineRoutePhoneChoice?.phone ?? null)
    : homeownerSmsPhone;
  const inlineReplyFromNumber =
    latestHomeownerSmsRoute?.businessPhone ?? preferredFromNumber;
  // Flag on: neither box submits a number the page filled in. The server picks
  // it at submit time; these are only what it would pick now, per phone.
  const automaticSenderFor = (toAddress: string | null) =>
    isEstablishedSenderEnabled() && !isAcquisitionMember && homeownerContactId && toAddress
      ? loadAutomaticSender(supabase, {
          orgId: lead.org_id,
          contactId: homeownerContactId,
          propertyId: lead.id,
          toAddress,
        })
      : null;
  const composerSenderPromise = automaticSenderFor(homeownerSmsPhone);
  const automaticSendersPromise = Promise.all([
    composerSenderPromise,
    inlineReplyPhone === homeownerSmsPhone
      ? composerSenderPromise
      : automaticSenderFor(inlineReplyPhone),
  ]);
  const inlineReplyPhoneUnavailableMessage =
    latestHomeownerSmsRoute && inlineRoutePhoneChoice?.lineType === "landline"
      ? "This thread number is saved as a landline — use a mobile number for SMS."
      : latestHomeownerSmsRoute && !inlineReplyPhone
        ? "This thread number is not saved on the homeowner contact — save it before replying."
        : undefined;
  // Preserve the header composer's preferred-phone presentation, but verify
  // the inline thread's exact saved phone when it uses another slot.
  const inlineSmsPhoneSuppressionPromise = inlineReplyPhone
    ? inlineReplyPhone !== homeownerSmsPhone
      ? isSmsPhoneSuppressed(supabase, inlineReplyPhone, lead.org_id)
          .then((value) => ({ ok: true as const, value }))
          .catch(() => ({ ok: false as const, value: null }))
      : smsPhoneSuppressionPromise
    : Promise.resolve({ ok: true as const, value: false });

  const [
    acquisitionHistory,
    esign,
    { prevId, nextId },
    sessionUser,
    openWorkResult,
    liveAppointmentsResult,
    appointmentHistory,
    assignmentEpisodes,
    smsConsentEventsResult,
    phoneSuppressionResult,
    { outcomeDrip, outcomeDripUnknown },
    notesResult,
    leadEventsResult,
    normaRowsResult,
    { normaQueueEntry, normaQueueReassignment },
    tagRowsResult,
    assigneeUsers,
    [startedCallsResult, unstartedCallsResult],
    templateOptions,
    homeownerHouses,
    viewerPrefs,
  ] = settledCoreReads;
  const inlinePhoneSuppressionResult = await inlineSmsPhoneSuppressionPromise;
  const [composerSender, inlineReplySender] = await automaticSendersPromise;
  const initialVoicemailDrops = await voicemailDropsPromise;
  const initialNormaCalls = await normaCallsPromise;
  // loadIntegrationPrefs supplies the persisted timezone when available and
  // keeps the historical Chicago fallback for unset or invalid preferences.
  const viewerTimezone = viewerPrefs?.timezone ?? "America/Chicago";

  // Notes — newest first for the feed component.
  const { data: notesRaw, error: notesError } = notesResult;
  const initialNotes = (notesRaw ?? []) as LeadNoteRow[];

  // Append-only lead activity — newest bounded window, merged client-side
  // with canonical messages, notes, and calls.
  const { data: leadEventsRaw, error: leadEventsError } = leadEventsResult;
  const initialLeadEvents = (leadEventsRaw ?? []) as LeadEvent[];

  // Norma call requests for this lead (members can read them). A read failure
  // (for example the table not existing yet) just hides the in-flight state;
  // the request action re-checks everything server-side.
  const { data: normaRowsRaw } = normaRowsResult;
  const normaRequests = (normaRowsRaw ?? []) as NormaRequestView[];
  const openNormaRequest = findOpenNormaRequest(normaRequests);
  const lastNormaResult = findLastCompletedNormaRequest(normaRequests);

  const { data: tagRowsRaw, error: tagRowsError } = tagRowsResult;
  const initialTags: TagRow[] = [];
  for (const r of tagRowsRaw ?? []) {
    const t = (r as { tags: TagRow | null }).tags;
    if (t) initialTags.push(t);
  }

  const callRollupError =
    startedCallsResult.error ?? unstartedCallsResult.error;
  const initialCallRows = callRollupError
    ? []
    : selectLatestCallActivityRows([
        ...((startedCallsResult.data ??
          []) as unknown as CallActivityRollupRow[]),
        ...((unstartedCallsResult.data ??
          []) as unknown as CallActivityRollupRow[]),
      ]);

  const { data: openWorkRaw, error: openWorkError } = openWorkResult;
  if (openWorkError) {
    console.error("[leads] open work fetch failed", {
      message: openWorkError.message,
      code: openWorkError.code,
    });
  }
  const openWork = (openWorkRaw ?? []) as Array<{
    id: string;
    title: string;
    due_at: string;
    end_at: string | null;
    assignee_id: string;
    type: string;
  }>;
  const { data: liveAppointmentsRaw, error: liveAppointmentsError } =
    liveAppointmentsResult;
  const liveAppointments = (liveAppointmentsRaw ??
    []) as unknown as LeadAppointmentRow[];
  // The database result is already due-date ordered. Appointments and plain
  // tasks compete in one timeline; filtering first could show a 3 PM callback
  // while hiding the real 9 AM appointment.
  const nextTask = (openWork[0] ?? null) as LeadNextTask | null;

  const consentState: ConsentState | null = smsConsentEventsResult.error
    ? null
    : computeConsentState(smsConsentEventsResult.data ?? []);
  const smsPresentation = deriveLeadSmsPresentation({
    hasContact: Boolean(lead.homeowner),
    hasUsablePhone: Boolean(
      homeownerSmsChoice && homeownerSmsChoice.lineType !== "landline",
    ),
    consentState,
    contactSmsOptedOut: lead.homeowner?.sms_opted_out ?? false,
    propertySmsOptedOut: lead.outreach_dispo === "opted_out",
    phoneSuppressed: phoneSuppressionResult.ok
      ? phoneSuppressionResult.value
      : null,
    outreachDispo: lead.outreach_dispo,
    phoneLineType: homeownerSmsChoice?.lineType ?? null,
  });
  // Invalid thread routes (unsaved or landline) keep InlineReply's more
  // specific explanation. Valid routes get a full restriction decision for
  // their exact slot instead of inheriting the header phone's result.
  const inlineSmsPresentation = latestHomeownerSmsRoute
    ? deriveLeadSmsPresentation({
        hasContact: Boolean(lead.homeowner),
        // Unsaved and landline established routes are explained by
        // InlineReply. Keep this gate focused on contact/property-wide
        // restrictions and the exact route's suppression state.
        hasUsablePhone: true,
        consentState,
        contactSmsOptedOut: lead.homeowner?.sms_opted_out ?? false,
        propertySmsOptedOut: lead.outreach_dispo === "opted_out",
        phoneSuppressed: inlinePhoneSuppressionResult.ok
          ? inlinePhoneSuppressionResult.value
          : null,
        outreachDispo: lead.outreach_dispo,
        phoneLineType: inlineRoutePhoneChoice?.lineType ?? null,
      })
    : smsPresentation;
  // Acquisitions uses the exact saved thread recipient when one is available
  // (`replyToPhone={inlineReplyPhone}`). The header gate must make the same
  // phone-level decision or a divergent thread number can be displayed as
  // textable while the composer is correctly fenced (or vice versa). When a
  // thread route is unusable, RepSmsComposer falls back to the context's best
  // mobile and the header's best-phone presentation remains authoritative.
  const acquisitionSmsPresentation = inlineReplyPhone
    ? inlineSmsPresentation
    : smsPresentation;

  // Resolve both active and former organization members. Former owners and
  // note authors remain named for audit history but are excluded from pickers.
  const authorEmails: Record<string, string> = {};
  let assigneeEmail: string | null = null;
  for (const member of assigneeUsers) {
    const label = teamMemberPrimaryLabel(member, sessionUser?.id ?? null);
    if (label) authorEmails[member.id] = label;
  }
  if (lead.assigned_user_id) {
    assigneeEmail = authorEmails[lead.assigned_user_id] ?? null;
  }

  const zillowHref = zillowUrl({
    address: lead.address,
    city: lead.city,
    state: lead.state,
    zip: lead.zip,
  });
  const homeownerName = lead.homeowner
    ? lead.homeowner.contact_type === "entity"
      ? lead.homeowner.entity_name
      : [lead.homeowner.first_name, lead.homeowner.last_name]
          .filter(Boolean)
          .join(" ") || null
    : null;
  const locationLine =
    [lead.city, lead.state, lead.zip].filter(Boolean).join(", ") || "—";
  const homeownerMailingAddress = (() => {
    const details = lead.homeowner?.homeowner_details;
    if (!details) return null;
    if (details.mailing_address?.includes(",")) return details.mailing_address;
    return (
      [
        details.mailing_address,
        details.mailing_city,
        details.mailing_state,
        details.mailing_zip,
      ]
        .filter(Boolean)
        .join(", ") || null
    );
  })();
  const inlineReplyUnavailable = !lead.homeowner?.id || !inlineReplyPhone;
  const cassStatusLabel = lead.cass_status
    .replace(/_/g, " ")
    .replace(/^./, (character) => character.toUpperCase());

  // Cheap server-side decision: a rep logs only their own lead; an owner logs for the assignee.
  // Lifecycle controls follow the My Leads panel rule: owner of THIS lead's
  // org (memberships.org_id = lead org), not owner of any org.
  const viewerIsLeadOrgOwner = isLeadOrgOwner(
    callerMemberships,
    sessionUser?.id,
    lead.org_id,
  );
  const viewerIsOwner = callerMemberships.some((m) => m.user_id === sessionUser?.id && m.role === "owner");
  const logFollowUpDisabledReason = !lead.assigned_user_id
    ? MY_LEAD_ROW_REASON_COPY.unassigned
    : lead.assigned_user_id === sessionUser?.id || viewerIsOwner
      ? null
      : MY_LEAD_ROW_REASON_COPY.other_rep;

  const ownerBadge = (
    <MultiHouseBadge houses={homeownerHouses} contactId={lead.homeowner?.id ?? null} ownerName={homeownerName} currentPropertyId={lead.id} testId="lead-houses" />
  );

  const heroActions = (
    <>
      <SoftphoneLeadButton lead={detailSoftphoneLead} />
      <SmsEntryPointGate
        restricted={isAcquisitionMember ? acquisitionSmsPresentation.smsRestricted : smsPresentation.smsRestricted}
        placement="header"
        restrictionLabel={isAcquisitionMember ? acquisitionSmsPresentation.consentLabel : smsPresentation.consentLabel}
        restrictionDetail={isAcquisitionMember ? acquisitionSmsPresentation.consentDetail : smsPresentation.consentDetail}
      >
        <fieldset disabled={training} inert={training || undefined} className="contents">{isAcquisitionMember ? <LeadRepSmsComposer propertyId={lead.id} replyToPhone={inlineReplyPhone} inboundMessageId={newestInboundMessageId} placement="action" /> : <SmsComposer
          propertyId={lead.id}
          homeownerContactId={lead.homeowner?.id ?? null}
          homeownerPhone={homeownerSmsPhone}
          homeownerName={homeownerName}
          preferredFromNumber={preferredFromNumber}
          automaticSender={composerSender}
          templates={templateOptions}
        />}</fieldset>
      </SmsEntryPointGate>
      <fieldset disabled={training} inert={training || undefined} className="contents"><BookAppointmentPopover
        propertyId={lead.id}
        contactId={lead.homeowner?.id ?? undefined}
        subjectLabel={lead.address}
        currentUserId={sessionUser?.id ?? null}
        triggerLabel="Book appt"
      /></fieldset>
      <Link
        href={myLeadsHref(lead.id)}
        data-testid="open-in-my-leads"
        className={buttonVariants({ variant: "outline", size: "sm" })}
      >
        Open in My Leads
      </Link>
      <fieldset disabled={training} inert={training || undefined} className="contents"><LogFollowUpTrigger /></fieldset>
      <fieldset disabled={training} inert={training || undefined} className="contents"><HaveNormaCallButton
        propertyId={lead.id}
        sellerName={homeownerName}
        propertyAddress={lead.address}
        openRequest={
          openNormaRequest
            ? { id: openNormaRequest.id, status: openNormaRequest.status, attempt: openNormaRequest.attempt ?? null }
            : null
        }
        lastResult={lastNormaResult ? { id: lastNormaResult.id, outcome: lastNormaResult.outcome } : null}
      /></fieldset>
      <fieldset disabled={training} inert={training || undefined} className="contents"><NormaQueueChip propertyId={lead.id} entry={normaQueueEntry} reassignment={normaQueueReassignment} /></fieldset>
      {zillowHref ? (
        <a
          href={zillowHref}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="View on Zillow"
          data-testid="zillow-link-header"
          className={buttonVariants({
            variant: "outline",
            size: "sm",
            className:
              "min-h-9 border-white/80 bg-white/95 text-slate-950 shadow-sm hover:bg-white",
          })}
        >
          Zillow
          <ExternalLink className="ml-1 h-4 w-4" />
        </a>
      ) : null}
      <fieldset disabled={training} inert={training || undefined} className="contents"><SendForSignature
        propertyId={lead.id}
        initialBlockers={esign.blockers}
        preflightAction={loadLeadEsignPreflightAction}
        sendAction={sendContractAction}
      /></fieldset>
      {!lead.homeowner || !lead.homeowner.phone_1 ? (
        <fieldset disabled={training} inert={training || undefined} className="contents"><SkipTraceButton propertyId={lead.id} /></fieldset>
      ) : null}
      <span className="border-border inline-flex overflow-hidden rounded-full border [&_[data-slot=button]]:rounded-none [&_[data-slot=button]]:border-0">
        {prevId ? (
          <Link href={`/leads/${prevId}`}>
            <Button
              variant="ghost"
              size="icon-sm"
              className="min-w-9"
              aria-label="Previous"
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
          </Link>
        ) : (
          <Button
            variant="ghost"
            size="icon-sm"
            className="min-w-9"
            disabled
            aria-label="No previous"
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
        )}
        <span className="bg-border w-px" aria-hidden />
        {nextId ? (
          <Link href={`/leads/${nextId}`}>
            <Button
              variant="ghost"
              size="icon-sm"
              className="min-w-9"
              aria-label="Next"
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </Link>
        ) : (
          <Button
            variant="ghost"
            size="icon-sm"
            className="min-w-9"
            disabled
            aria-label="No next"
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
        )}
      </span>
    </>
  );

  return (
    <Page className="gap-0 p-0">
      {/* Keep follow-up state above the hero and its independently streamed imagery. */}
      <LogFollowUpProvider
        propertyId={lead.id}
        propertyLabel={lead.address}
        assigneeId={lead.assigned_user_id ?? null}
        disabledReason={logFollowUpDisabledReason}
        viewer={sessionUser ? { userId: sessionUser.id, orgId: lead.org_id } : null}
      >
      <LeadOutcomeProvider>
      <LeadMediaHero
        actions={heroActions}
        mediaSlot={
          <LeadMediaImageSlot
            address={lead.address}
            location={{
              lat: lead.lat,
              lon: lead.lon,
              address: lead.address,
              city: lead.city,
              state: lead.state,
              zip: lead.zip,
            }}
          />
        }
        address={lead.address}
        locationLine={locationLine}
        homeownerName={homeownerName}
        ownerBadge={ownerBadge}
        collectionHref={collection.href}
        collectionLabel={collection.label}
      />
      <DealSnapshotStrip lead={lead} />
      {training ? <Badge variant="secondary">Internal training · Fictional homeowner</Badge> : null}

      <LeadIdentityActions
        workingState={
          <>
            <fieldset disabled={training} inert={training || undefined} className="contents"><LeadStatusWidget
              propertyId={lead.id}
              initialStatus={lead.status as PropertyStatus}
              address={lead.address}
            /></fieldset>
            <fieldset disabled={training} inert={training || undefined} className="contents"><LeadMotivationWidget
              propertyId={lead.id}
              address={lead.address}
              initial={lead.motivation_level as MotivationLevel | null}
            /></fieldset>
            <fieldset disabled={training} inert={training || undefined} className="contents"><LeadAssigneeWidget
              propertyId={lead.id}
              address={lead.address}
              initialAssigneeId={lead.assigned_user_id}
              initialAssigneeEmail={assigneeEmail}
              currentUserId={sessionUser?.id ?? null}
            /></fieldset>
            {showOutcomeBar ? (
              <fieldset disabled={training} inert={training || undefined} className="contents"><LeadOutcomeSection
                propertyId={lead.id}
                address={lead.address}
                initialDispo={lead.outreach_dispo}
                propertyStatus={lead.status}
                currentUserId={sessionUser?.id ?? null}
                drip={outcomeDrip}
                dripUnknown={outcomeDripUnknown}
              /></fieldset>
            ) : null}
          </>
        }
        nextAction={
          openWorkError ? (
            <div
              className="border-destructive/40 bg-destructive/5 text-destructive rounded-lg border px-3 py-2 text-sm font-semibold"
              role="alert"
              data-testid="lead-next-action-load-failure"
            >
              Next action did not load. Task data is unavailable. This is not
              the same as having no next action.
            </div>
          ) : (
            <NextActionCard task={nextTask} timezone={viewerTimezone} compact />
          )
        }
        recordSignals={
          <>
            {lead.market ? (
              <Badge variant="secondary">{lead.market}</Badge>
            ) : null}
            {lead.is_vacant ? (
              <Badge variant="destructive">Vacant</Badge>
            ) : null}
            {lead.absentee_flag ? (
              <Badge variant="secondary">Absentee</Badge>
            ) : null}
            <Badge
              variant={lead.cass_status === "verified" ? "default" : "outline"}
            >
              Address: {systemLabel(CASS_STATUS_LABELS, lead.cass_status)}
            </Badge>
            <Badge
              variant={smsPresentation.smsRestricted ? "outline" : "secondary"}
              data-testid="lead-sms-consent-chip"
            >
              SMS: {smsPresentation.consentLabel}
            </Badge>
          </>
        }
      />

      {warning ? (
        <div
          className="mx-4 mt-4 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm md:mx-6 dark:border-amber-500/40 dark:bg-amber-500/10"
          role="alert"
          data-testid="lead-save-warning"
        >
          {warning}
        </div>
      ) : null}

      <div className="mx-4 mt-4 md:mx-6">
        <AiAttentionBanner
          propertyId={lead.id}
          initialVisible={lead.needs_human_attention}
          reason={lead.last_ai_escalation_reason}
          escalatedAt={lead.last_ai_escalation_at}
          nowMs={requestNowMs}
        />
      </div>

      <section
        aria-labelledby="lead-workspace-heading"
        data-testid="lead-workspace-primary"
        className="@container/lead-workspace px-4 pt-3.5 pb-7 md:px-6 [&_button]:min-h-9"
      >
        <h2 id="lead-workspace-heading" className="sr-only">
          Activity
        </h2>
        <div className="grid min-w-0 items-start gap-[14px] xl:grid-cols-[minmax(0,1fr)_340px]">
          <div className="min-w-0 space-y-3">
            <LeadActivityTimeline
              key={lead.id}
              propertyId={lead.id}
              contactId={lead.homeowner?.id ?? null}
              initialMessages={initialMessages}
              initialNotes={initialNotes}
              initialCalls={initialCallRows}
              initialEvents={initialLeadEvents}
              initialAcquisitionHistory={acquisitionHistory}
              initialVoicemailDrops={initialVoicemailDrops}
              messageError={threadError?.message ?? null}
              noteError={notesError?.message ?? null}
              callError={callRollupError?.message ?? null}
              eventError={leadEventsError?.message ?? null}
              normaRequests={normaRequests}
              initialNormaCalls={initialNormaCalls}
              normaRecordingOrigin={normaRecordingOrigin()}
              authorEmails={authorEmails}
              currentUserId={sessionUser?.id ?? null}
              currentUserEmail={sessionUser?.email ?? null}
              jitterHost={process.env.NEXT_PUBLIC_JITTER_HOST ?? ""}
            />
            <ContractsCard
              contracts={esign.contracts}
              loadError={esign.contractsError}
              actions={{
                viewAction: viewContractAction,
                remindAction: remindContractAction,
                voidAction: voidContractAction,
                retryAction: retryContractAction,
                fixSignerEmailAndResendAction:
                  fixSignerEmailAndResendContractAction,
                confirmNotSentAction: confirmContractNotSentAction,
                downloadAction: downloadLeadFileAction,
              }}
            />
            <div className="min-w-0" data-testid="lead-activity-composers">
              <SmsEntryPointGate
                restricted={inlineSmsPresentation.smsRestricted}
                placement="inline"
                restrictionLabel={inlineSmsPresentation.consentLabel}
                restrictionDetail={inlineSmsPresentation.consentDetail}
              >
                <fieldset disabled={training} inert={training || undefined} className="contents">{isAcquisitionMember ? null : <InlineReply
                  propertyId={lead.id}
                  homeownerContactId={lead.homeowner?.id ?? null}
                  homeownerPhone={inlineReplyPhone}
                  replyToPhone={inlineReplyPhone}
                  preferredFromNumber={inlineReplyFromNumber}
                  automaticSender={inlineReplySender}
                  inboundMessageId={newestInboundMessageId}
                  phoneUnavailableMessage={inlineReplyPhoneUnavailableMessage}
                  footerAction={
                    !inlineSmsPresentation.smsRestricted &&
                    !inlineReplyUnavailable ? (
                      <AddNoteComposer propertyId={lead.id} compact />
                    ) : null
                  }
                />}</fieldset>
              </SmsEntryPointGate>
              {isAcquisitionMember || inlineSmsPresentation.smsRestricted || inlineReplyUnavailable ? (
                <div className="mt-2 flex justify-end">
                  <AddNoteComposer propertyId={lead.id} compact />
                </div>
              ) : null}
            </div>
          </div>

          <aside className="flex min-w-0 flex-col gap-3" aria-label="Lead dossier">
            <Suspense fallback={<p className="text-sm text-muted-foreground">Loading property valuation…</p>}><LeadCompsSection propertyId={lead.id} /></Suspense>
            <fieldset disabled={training} inert={training || undefined} className="contents"><LeadDripCard propertyId={lead.id} /></fieldset>
            <LeadFilesCard
              files={esign.files}
              loadError={esign.filesError}
              downloadAction={downloadLeadFileAction}
            />
            <Suspense fallback={<p className="text-sm text-muted-foreground">Loading saved calculations…</p>}><LeadCalculationsSection propertyId={lead.id} /></Suspense>
            <Section title="Homeowner" compact>
              {lead.homeowner ? (
                <>
                  <Row label="Name" value={homeownerName} />
                  <div
                    className="flex min-w-0 items-center justify-between gap-3 border-b border-border/60 px-3 py-2"
                    data-slot="lead-detail-row"
                  >
                    <span className="min-w-0 break-all font-mono text-sm">
                      {formatPhoneDisplay(lead.homeowner.phone_1) || "No phone"}
                    </span>
                    <SoftphoneLeadButton lead={detailSoftphoneLead} compact />
                  </div>
                  <Row label="Phone 2" value={formatPhoneDisplay(lead.homeowner.phone_2)} mono />
                  <Row label="Phone 3" value={formatPhoneDisplay(lead.homeowner.phone_3)} mono />
                  <fieldset disabled={training} inert={training || undefined} className="contents">
                    <LeadPhoneNumbers
                      propertyId={lead.id}
                      numbers={(
                        [
                          { slot: 1, phone: lead.homeowner.phone_1, type: lead.homeowner.phone_1_type },
                          { slot: 2, phone: lead.homeowner.phone_2, type: lead.homeowner.phone_2_type },
                          { slot: 3, phone: lead.homeowner.phone_3, type: lead.homeowner.phone_3_type },
                        ] as const
                      ).flatMap((entry) =>
                        entry.phone ? [{ slot: entry.slot, phone: entry.phone, type: entry.type }] : [],
                      )}
                      mainPhoneE164={lead.homeowner.main_phone_e164 ?? null}
                      disabled={homeownerIsFallback}
                      disabledReason={
                        homeownerIsFallback
                          ? "This lead has no saved homeowner contact, so numbers can't be changed here."
                          : undefined
                      }
                    />
                  </fieldset>
                  <Row label="Email" value={lead.homeowner.email} />
                  <Row label="Mailing" value={homeownerMailingAddress} />
                  <Row
                    label="SMS consent"
                    value={`${smsPresentation.consentLabel} — ${smsPresentation.consentDetail}`}
                    testId="lead-sms-consent-row"
                  />
                  <Row
                    label="SMS restriction"
                    value={
                      smsPresentation.smsRestricted
                        ? `SMS disabled — ${smsPresentation.consentLabel}`
                        : "No SMS opt-out recorded"
                    }
                    testId="lead-sms-restriction-row"
                  />
                  <Row
                    label="Contact DNC flag"
                    value={formatBool(lead.homeowner.do_not_contact)}
                  />
                </>
              ) : (
                <div className="space-y-3 p-3">
                  <EmptyRow text="No homeowner linked yet" />
                </div>
              )}
              {smsPresentation.readFailed ? (
                <div className="p-3">
                  <LeadLoadFailure
                    title="SMS consent status is incomplete"
                    detail="One or more consent sources failed to load. Retry before relying on this status."
                    testId="lead-sms-consent-load-failure"
                  />
                </div>
              ) : null}
            </Section>

            <Section title="Tasks & appointments" id="set-next-action" compact>
              <div className="flex justify-end border-b border-border/60 p-3">
                <fieldset disabled={training} inert={training || undefined} className="contents"><BookAppointmentPopover
                  propertyId={lead.id}
                  contactId={lead.homeowner?.id ?? undefined}
                  subjectLabel={lead.address}
                  currentUserId={sessionUser?.id ?? null}
                  triggerLabel="Book appointment"
                /></fieldset>
              </div>
              <div id="lead-appointments" className="border-b border-border/60">
                {liveAppointmentsError || !appointmentHistory.ok ? (
                  <div className="p-3">
                    <LeadLoadFailure
                      title="Appointments did not load"
                      detail="Appointment data is unavailable. Retry instead of treating this as an empty schedule."
                      testId="lead-appointments-load-failure"
                    />
                  </div>
                ) : (
                  <LeadAppointmentsSection
                    propertyId={lead.id}
                    appointments={liveAppointments}
                    history={{
                      rows: appointmentHistory.rows,
                      hasMore: appointmentHistory.hasMore,
                      cursor: appointmentHistory.cursor,
                    }}
                    viewerId={sessionUser?.id ?? null}
                    viewerIsOwner={viewerIsLeadOrgOwner}
                    timezone={viewerTimezone}
                    nowMs={requestNowMs}
                  />
                )}
              </div>
              <AssignmentEpisodeHistory
                rows={assignmentEpisodes}
                labels={authorEmails}
              />
              <fieldset disabled={training} inert={training || undefined} className="contents"><LeadTaskWidget
                propertyId={lead.id}
                address={lead.address}
                currentUserId={sessionUser?.id ?? null}
                initialAssigneeId={lead.assigned_user_id}
              /></fieldset>
            </Section>

            <Section title="Tags" compact>
              {tagRowsError ? (
                <div className="p-3">
                  <LeadLoadFailure
                    title="Tags did not load"
                    detail="Tag data is unavailable. Retry instead of treating this as an untagged lead."
                    testId="lead-tags-load-failure"
                  />
                </div>
              ) : (
                <TagsSection propertyId={lead.id} initial={initialTags} />
              )}
            </Section>

            <Section title="Automation & enrichment" compact>
              <div className="flex flex-col items-stretch gap-2 text-xs [&_label]:min-h-9 [&_label]:justify-between [&_label]:border-0 [&_label]:px-0 sm:[&_label]:min-h-0 [&_button]:w-auto [&_button]:self-start">
                <fieldset disabled={training} inert={training || undefined} className="contents"><AiResponderToggle
                  propertyId={lead.id}
                  initialDisabled={lead.ai_responder_disabled}
                /></fieldset>
                <fieldset disabled={training} inert={training || undefined} className="contents"><SkipTraceToggle
                  propertyId={lead.id}
                  initialDisabled={lead.skip_trace_disabled}
                /></fieldset>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-muted-foreground">
                    Address (CASS: {cassStatusLabel})
                  </span>
                  <fieldset disabled={training} inert={training || undefined} className="contents"><CassWidget
                    propertyId={lead.id}
                    cassStatus={lead.cass_status}
                  /></fieldset>
                </div>
              </div>
            </Section>

            <details
              className="border-border bg-card rounded-xl border"
              data-testid="lead-full-record"
            >
              <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 px-3.5 py-3 text-xs font-bold">
                <span>Full record</span>
                <span className="text-muted-foreground text-[11px] font-normal">
                  property · USPS · contacts · identifiers · admin
                </span>
              </summary>
              <div className="border-t border-border">
                {zillowHref ? (
                  <a
                    href={zillowHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="zillow-link-panel"
                    className="flex min-h-9 items-center justify-between gap-2 border-b border-border/60 px-3 py-2 text-xs font-semibold hover:bg-muted"
                  >
                    View on Zillow
                    <ExternalLink className="size-3.5" aria-hidden />
                  </a>
                ) : null}
                <Row label="Beds" value={lead.beds} />
                <Row label="Baths" value={lead.baths} />
                <Row label="Square feet" value={lead.sqft} />
                <Row label="Year built" value={lead.year_built} />
                <Row
                  label="Listing price"
                  value={lead.listing_price}
                  format="currency"
                />
                <Row label="ARV" value={lead.arv} format="currency" />
                <Row
                  label="Repair estimate"
                  value={lead.repair_estimate}
                  format="currency"
                />
                <Row
                  label="Mortgage balance"
                  value={lead.mortgage_balance}
                  format="currency"
                />
                <Row
                  label="Equity (est.)"
                  value={lead.equity_estimate}
                  format="currency"
                />
                <Row
                  label="Source"
                  value={
                    lead.source
                      ? systemLabel(LEAD_SOURCE_LABELS, lead.source)
                      : null
                  }
                />
                <Row
                  label="CASS status"
                  value={systemLabel(CASS_STATUS_LABELS, lead.cass_status)}
                />
                <Row
                  label="Last verified"
                  value={formatDate(lead.cass_verified_at)}
                />
                <Row label="Vacant" value={formatBool(lead.is_vacant)} />
                <Row
                  label="Vacant since"
                  value={formatDate(lead.vacant_since)}
                />
                <Row label="Seasonal" value={formatBool(lead.is_seasonal)} />
                <Row
                  label="Residential"
                  value={formatBool(lead.is_residential)}
                />
                <Row
                  label="Owner moved"
                  value={formatDate(lead.owner_moved_at)}
                />
                <Row
                  label="NCOA verified"
                  value={formatDate(lead.ncoa_verified_at)}
                />
                <Row label="Homeowner" value={homeownerName} />
                <Row label="Phone 1" value={formatPhoneDisplay(lead.homeowner?.phone_1)} mono />
                <Row label="Phone 2" value={formatPhoneDisplay(lead.homeowner?.phone_2)} mono />
                <Row label="Phone 3" value={formatPhoneDisplay(lead.homeowner?.phone_3)} mono />
                <Row label="Homeowner email" value={lead.homeowner?.email} />
                <Row label="Mailing address" value={homeownerMailingAddress} />
                <Row
                  label="SMS consent"
                  value={`${smsPresentation.consentLabel} — ${smsPresentation.consentDetail}`}
                />
                <Row
                  label="SMS restriction"
                  value={
                    smsPresentation.smsRestricted
                      ? `SMS disabled — ${smsPresentation.consentLabel}`
                      : "No SMS opt-out recorded"
                  }
                />
                <Row
                  label="Contact DNC flag"
                  value={formatBool(lead.homeowner?.do_not_contact)}
                />
                <Row
                  label="Listing agent"
                  value={
                    lead.agent
                      ? [lead.agent.first_name, lead.agent.last_name]
                          .filter(Boolean)
                          .join(" ")
                      : "No listing agent linked"
                  }
                />
                <Row label="Agent phone" value={formatPhoneDisplay(lead.agent?.phone_1)} mono />
                <Row label="Agent email" value={lead.agent?.email} />
                <Row
                  label="Brokerage"
                  value={lead.agent?.agent_details?.brokerage}
                />
                <Row
                  label="License #"
                  value={lead.agent?.agent_details?.license_number}
                  mono
                />
                {lead.notes ? (
                  <div className="border-b border-border/60 px-3 py-3">
                    <p className="text-muted-foreground text-xs">
                      Imported notes (legacy)
                    </p>
                    <p className="mt-1 whitespace-pre-wrap break-words text-sm">
                      {lead.notes}
                    </p>
                  </div>
                ) : null}
                <Row label="APN" value={lead.apn} mono />
                <Row label="ZPID" value={lead.zpid} mono />
                <Row label="MLS #" value={lead.mls_number} mono />
                <Row label="FIPS" value={lead.fips_code} mono />
                <Row label="Regrid" value={lead.regrid_id} mono />
                <Row label="ATTOM" value={lead.attom_id} mono />
                <div className="space-y-3 p-3">
                  <p className="text-muted-foreground text-xs">
                    Destructive record actions are kept separate from daily lead
                    work.
                  </p>
                  <fieldset disabled={training} inert={training || undefined} className="contents"><DeleteLeadButton
                    propertyId={lead.id}
                    address={lead.address}
                    redirectHref={collection.href}
                  /></fieldset>
                </div>
              </div>
            </details>
          </aside>
        </div>
      </section>
      </LeadOutcomeProvider>
      </LogFollowUpProvider>
    </Page>
  );
}

function DealSnapshotStrip({ lead }: { lead: DetailedLead }) {
  const propertyFacts = [
    lead.beds != null ? `${lead.beds}bd` : null,
    lead.baths != null ? `${lead.baths}ba` : null,
    lead.sqft != null ? `${Number(lead.sqft).toLocaleString()} sqft` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const stats = [
    {
      label: "Equity (est.)",
      value: formatCurrency(lead.equity_estimate),
      accent: true,
    },
    { label: "ARV", value: formatCurrency(lead.arv) },
    { label: "Repair est.", value: formatCurrency(lead.repair_estimate) },
    { label: "Mortgage bal.", value: formatCurrency(lead.mortgage_balance) },
    {
      label: "Property",
      value: propertyFacts || "—",
      detail: [lead.year_built ? `Built ${lead.year_built}` : null, lead.source]
        .filter(Boolean)
        .join(" · "),
    },
  ];
  return (
    <section
      className="bg-background grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-2.5 px-4 pt-3 md:px-6"
      data-testid="lead-deal-snapshot"
      aria-label="Deal snapshot"
    >
      {stats.map((stat) => (
        <div
          key={stat.label}
          className={`min-w-0 rounded-[14px] border px-4 py-3 ${
            stat.accent
              ? "border-border border-l-[3px] border-l-emerald-700 bg-card text-emerald-950"
              : "border-border bg-card"
          }`}
        >
          <p className="text-muted-foreground text-[10px] font-black tracking-[0.14em] uppercase">
            {stat.label}
          </p>
          <p className="mt-1 text-lg font-black break-words tabular-nums">
            {stat.value}
          </p>
          {stat.detail ? (
            <p className="text-muted-foreground mt-0.5 text-[11px] break-words">
              {stat.detail}
            </p>
          ) : null}
        </div>
      ))}
    </section>
  );
}

function formatCurrency(value: number | null | undefined): string {
  return value == null
    ? "—"
    : new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: "USD",
        maximumFractionDigits: 0,
      }).format(value);
}

async function loadDncRetryNeeded(
  supabase: Awaited<ReturnType<typeof createClient>>,
  lead: DetailedLead,
): Promise<boolean> {
  const contactId = lead.homeowner_contact_id;
  if (lead.outreach_dispo !== "dnc" || !contactId) return false;
  const [consent, siblings] = await Promise.all([
    getConsentStateStrict(supabase, contactId, "sms"),
    supabase.from("properties").select("id").eq("homeowner_contact_id", contactId),
  ]);
  const propertyIds = (siblings.data ?? []).map((row) => row.id);
  let hasLiveDrip = false;
  if (propertyIds.length > 0) {
    const { count } = await supabase
      .from("sequence_enrollments")
      .select("id", { count: "exact", head: true })
      .in("property_id", propertyIds)
      .in("status", ["active", "paused"]);
    hasLiveDrip = (count ?? 0) > 0;
  }
  return isDncSuppressionIncomplete({
    outreachDispo: lead.outreach_dispo,
    hasContact: true,
    contactBlocked: Boolean(
      lead.homeowner?.do_not_contact || lead.homeowner?.sms_opted_out,
    ),
    smsConsentState: consent.ok ? consent.state : null,
    hasLiveDrip,
  });
}

function LockedDncPropertyDetail({
  lead,
  dncRetryNeeded,
  normaCalls,
  prevId,
  nextId,
  mode,
  isAcquisitionMember,
}: {
  lead: DetailedLead;
  dncRetryNeeded: boolean;
  normaCalls: NormaCallsResult;
  prevId: string | null;
  nextId: string | null;
  mode: "prospect" | "lead";
  isAcquisitionMember: boolean;
}) {
  const collection = leadDetailCollection(isAcquisitionMember, mode);
  const collectionHref = collection.href;
  const collectionLabel = collection.label;
  const recordLabel = mode === "prospect" ? "prospect" : "lead";
  const zillowHref = zillowUrl({
    address: lead.address,
    city: lead.city,
    state: lead.state,
    zip: lead.zip,
  });
  return (
    <Page>
      <PageHeader
        breadcrumb={[
          { label: "Workspace" },
          { label: collectionLabel, href: collectionHref },
          { label: lead.address },
        ]}
        title={lead.address}
        description={
          [lead.city, lead.state, lead.zip].filter(Boolean).join(", ") || "—"
        }
        actions={
          <div className="grid w-full grid-cols-2 gap-2 [&_button]:min-h-11 sm:flex sm:w-auto sm:items-center">
            <Link href={collectionHref}>
              <Button
                variant="outline"
                size="sm"
                aria-label={`Back to ${collectionLabel.toLowerCase()}`}
              >
                <ChevronLeft className="mr-1 h-4 w-4" />
                Back to {collectionLabel.toLowerCase()}
              </Button>
            </Link>
            {zillowHref ? (
              <a
                href={zillowHref}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="View on Zillow"
                className={buttonVariants({
                  variant: "outline",
                  size: "sm",
                  className: "min-h-11",
                })}
              >
                <ExternalLink className="mr-1 h-4 w-4" />
                Zillow
              </a>
            ) : null}
            {prevId ? (
              <Link href={`/leads/${prevId}`}>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Previous ${recordLabel}`}
                  className="min-w-11"
                >
                  <ChevronLeft className="h-4 w-4" />
                </Button>
              </Link>
            ) : null}
            {nextId ? (
              <Link href={`/leads/${nextId}`}>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Next ${recordLabel}`}
                  className="min-w-11"
                >
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </Link>
            ) : null}
          </div>
        }
      />

      <div
        className="border-foreground bg-muted rounded-md border-2 p-4"
        role="status"
        data-testid="permanent-dnc-lock"
      >
        <div className="font-mono text-sm font-bold tracking-wide">
          ⊘ PERMANENT DO NOT CONTACT
        </div>
        <p className="text-muted-foreground mt-1 text-sm">
          This record is permanently locked and read-only. Its historical
          pipeline stage is preserved for audit history.
        </p>
        {dncRetryNeeded ? <DncRetryNotice propertyId={lead.id} /> : null}
      </div>

      <div className="flex flex-wrap gap-2">
        <Badge variant="outline">
          Historical stage: {systemLabel(PROPERTY_STATUS_LABELS, lead.status)}
        </Badge>
        {lead.market ? <Badge variant="secondary">{lead.market}</Badge> : null}
        {lead.outreach_dispo ? (
          <Badge variant="outline">
            Disposition:{" "}
            {systemLabel(OUTREACH_DISPOSITION_LABELS, lead.outreach_dispo)}
          </Badge>
        ) : null}
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Section title="Property">
          <Row label="Beds" value={lead.beds} />
          <Row label="Baths" value={lead.baths} />
          <Row label="Square feet" value={lead.sqft} />
          <Row label="Year built" value={lead.year_built} />
          <Row
            label="Source"
            value={
              lead.source ? systemLabel(LEAD_SOURCE_LABELS, lead.source) : null
            }
          />
          <Row label="Created" value={formatDate(lead.created_at)} />
        </Section>

        <Section title="Homeowner">
          {lead.homeowner ? (
            <>
              <Row
                label="Name"
                value={
                  lead.homeowner.contact_type === "entity"
                    ? lead.homeowner.entity_name
                    : [lead.homeowner.first_name, lead.homeowner.last_name]
                        .filter(Boolean)
                        .join(" ")
                }
              />
              <Row label="Phone 1" value={formatPhoneDisplay(lead.homeowner.phone_1)} mono />
              <Row label="Phone 2" value={formatPhoneDisplay(lead.homeowner.phone_2)} mono />
              <Row label="Phone 3" value={formatPhoneDisplay(lead.homeowner.phone_3)} mono />
              <Row label="Email" value={lead.homeowner.email} />
              <Row label="Do not contact" value="Yes — permanent" />
            </>
          ) : (
            <EmptyRow text="No homeowner linked" />
          )}
        </Section>

        <Section title="Identifiers">
          <Row label="APN" value={lead.apn} mono />
          <Row label="ZPID" value={lead.zpid} mono />
          <Row label="MLS #" value={lead.mls_number} mono />
          <Row label="FIPS" value={lead.fips_code} mono />
        </Section>
      </div>

      <LockedNormaCalls
        key={lead.id}
        propertyId={lead.id}
        initial={normaCalls}
        recordingOrigin={normaRecordingOrigin()}
      />
    </Page>
  );
}

function Section({
  title,
  children,
  id,
  compact = false,
}: {
  title: string;
  children: React.ReactNode;
  id?: string;
  compact?: boolean;
}) {
  if (compact) {
    return (
      <div
        className="border-border bg-card flex min-w-0 flex-col gap-2 rounded-[14px] border p-3.5 [&_[data-slot=lead-detail-row]]:border-0 [&_[data-slot=lead-detail-row]]:px-0 [&_[data-slot=lead-detail-row]]:py-1 [&_[data-slot=lead-tags-row]]:border-0 [&_[data-slot=lead-tags-row]]:px-0 [&_[data-slot=lead-tags-row]]:py-1"
        id={id}
        data-lead-section="compact"
      >
        <div className="text-muted-foreground font-mono text-[10px] font-bold tracking-[0.1em] uppercase">
          {title}
        </div>
        <div className="flex min-w-0 flex-col">{children}</div>
      </div>
    );
  }
  return (
    <div className="flex min-w-0 flex-col gap-2" id={id}>
      <div className="text-muted-foreground text-xs font-semibold tracking-wide uppercase">
        {title}
      </div>
      <div className="border-border flex min-w-0 flex-col rounded-md border">
        {children}
      </div>
    </div>
  );
}

function Row({
  label,
  value,
  format,
  mono,
  testId,
}: {
  label: string;
  value: string | number | null | undefined;
  format?: "currency";
  mono?: boolean;
  testId?: string;
}) {
  const display =
    value == null || value === ""
      ? "—"
      : format === "currency" && typeof value === "number"
        ? `$${value.toLocaleString()}`
        : String(value);
  return (
    <div
      className="border-border/60 flex flex-col gap-1 border-b px-3 py-2 text-sm last:border-b-0 sm:flex-row sm:justify-between sm:gap-3"
      data-testid={testId}
      data-slot="lead-detail-row"
    >
      <span className="text-muted-foreground min-w-0">{label}</span>
      <span
        className={
          mono
            ? "min-w-0 break-all font-mono sm:text-right"
            : "min-w-0 break-words sm:text-right"
        }
        title={display}
      >
        {display}
      </span>
    </div>
  );
}

function EmptyRow({ text }: { text: string }) {
  return <div className="text-muted-foreground px-3 py-2 text-sm">{text}</div>;
}

function selectLatestCallActivityRows(
  rows: CallActivityRollupRow[],
): CallActivityRollupRow[] {
  return [...rows]
    .sort((a, b) => {
      const aTime = a.started_at ?? a.created_at;
      const bTime = b.started_at ?? b.created_at;
      return bTime.localeCompare(aTime) || b.id.localeCompare(a.id);
    })
    .slice(0, 20);
}

function formatDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  return new Date(iso).toLocaleDateString();
}

function formatBool(v: boolean | null | undefined): string | null {
  if (v == null) return null;
  return v ? "Yes" : "No";
}
