"use client";

import {
  AlertTriangleIcon,
  MessageSquareIcon,
  NotebookPenIcon,
  PhoneCallIcon,
  RotateCcwIcon,
  VoicemailIcon,
} from "lucide-react";
import { Fragment, useEffect, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/client";
import { messageDripLabels } from "@/lib/sequences/message-drip-labels";
import {
  voicemailDropTimelineText,
  type VoicemailDropTimelineRow,
} from "@/lib/sequences/voicemail-drop-step-config";
import { hasProofOfDelivery } from "@/lib/voicemail-drop/proof-link";

import {
  CallEventCard,
  type CallActivityRollupRow,
  useLeadCallRows,
} from "./lead-call-summary";
import {
  MessageBubble,
  type Message,
  useLeadMessages,
} from "./messages-thread";
import { NoteEventCard, type Note, useLeadNotes } from "./notes-feed";
import {
  compareActivityTimestamps,
  LeadEventPill,
  type LeadEvent,
  useLeadEvents,
} from "./lead-events";
import { NormaCallCard, NormaCallsFooter, useNormaCalls } from "./norma-calls";
import type { NormaCall, NormaCallsResult } from "@/lib/norma/switchboard-calls";
import type { NormaRequestView } from "@/lib/norma/view";

import {
  AcquisitionHistoryCard,
  useAcquisitionHistory,
} from "./acquisition-history";
import type {
  AcquisitionHistoryFact,
  AcquisitionHistoryResult,
} from "@/lib/leads/acquisition-history";

export type LeadActivityEvent =
  | {
      source: "acquisition";
      id: string;
      timestamp: string;
      row: AcquisitionHistoryFact;
    }
  | { source: "message"; id: string; timestamp: string; row: Message }
  | { source: "note"; id: string; timestamp: string; row: Note }
  | {
      source: "call";
      id: string;
      timestamp: string;
      row: CallActivityRollupRow;
      acquisitionDetails?: AcquisitionHistoryFact[];
    }
  | { source: "norma_call"; id: string; timestamp: string; row: NormaCall }
  | {
      source: "event";
      id: string;
      timestamp: string;
      row: LeadEvent;
    }
  | {
      source: "voicemail";
      id: string;
      timestamp: string;
      row: VoicemailDropTimelineRow;
    };

type SourceName = LeadActivityEvent["source"];

type Props = {
  propertyId: string;
  contactId: string | null;
  initialMessages: Message[];
  initialNotes: Note[];
  initialCalls: CallActivityRollupRow[];
  initialEvents: LeadEvent[];
  initialAcquisitionHistory?: AcquisitionHistoryResult;
  /** Read-only voicemail drop rows for this lead, newest first. */
  initialVoicemailDrops?: VoicemailDropTimelineRow[];
  messageError: string | null;
  noteError: string | null;
  callError: string | null;
  eventError: string | null;
  /** Norma call requests for this lead (callback preference and call detail). */
  normaRequests?: NormaRequestView[];
  /** Norma's calls, read live from Switchboard. */
  initialNormaCalls?: NormaCallsResult;
  normaRecordingOrigin?: string | null;
  authorEmails: Record<string, string>;
  currentUserId: string | null;
  currentUserEmail: string | null;
  jitterHost: string;
};

const CALL_ACTIVITY_WITH_ARTIFACTS =
  "id, created_at, started_at, outcome, disposition, recording_status, provider_recording_url, transcript_status, summary_status, jitter_attempt_id, jitter_session_id, provider, call_recordings(*), call_transcripts(*)";

export function LeadActivityTimeline(props: Props) {
  const {
    propertyId,
    contactId,
    authorEmails,
    currentUserId,
    currentUserEmail,
    jitterHost,
  } = props;
  const [messageSnapshot, setMessageSnapshot] = useState(props.initialMessages);
  const [noteSnapshot, setNoteSnapshot] = useState(props.initialNotes);
  const [callSnapshot, setCallSnapshot] = useState(props.initialCalls);
  const [eventSnapshot, setEventSnapshot] = useState(props.initialEvents);
  const [errors, setErrors] = useState<
    Partial<Record<SourceName, string | null>>
  >({
    message: props.messageError,
    note: props.noteError,
    call: props.callError,
    event: props.eventError,
  });
  const [retrying, setRetrying] = useState<SourceName | null>(null);

  useEffect(() => {
    setMessageSnapshot(props.initialMessages);
    setNoteSnapshot(props.initialNotes);
    setCallSnapshot(props.initialCalls);
    if (!props.eventError) setEventSnapshot(props.initialEvents);
    setErrors({
      message: props.messageError,
      note: props.noteError,
      call: props.callError,
      event: props.eventError,
    });
  }, [
    props.callError,
    props.eventError,
    props.initialCalls,
    props.initialEvents,
    props.initialMessages,
    props.initialNotes,
    props.messageError,
    props.noteError,
    propertyId,
  ]);

  const messages = useLeadMessages({
    initial: messageSnapshot,
    scope: {
      contactId,
      conversationId: null,
      matchMode: "lead",
      propertyId,
    },
  });
  const [dripLabels, setDripLabels] = useState<Record<string, string>>({});
  const outboundMessages = messages.filter((message) => message.direction === "outbound");
  const outboundMessageKey = outboundMessages.map((message) => `${message.id}:${message.status}:${message.created_at}`).join(",");
  useEffect(() => {
    let current = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (!outboundMessageKey) {
      setDripLabels({});
      return;
    }
    const ids = outboundMessages.map((message) => message.id);
    // A sent message can acquire its step-run association shortly after send.
    // Old ordinary SMS still gets one lookup, but never repeated polling.
    const retryable = new Set(outboundMessages.filter((message) =>
      message.status === "queued" || message.status === "sending" ||
      (Date.now() - Date.parse(message.created_at) < 5 * 60_000 && Date.now() >= Date.parse(message.created_at))
    ).map((message) => message.id));
    let unresolved = ids;
    let attempts = 0;
    const reconcile = async () => {
      attempts += 1;
      try {
        const labels = await messageDripLabels(createClient(), unresolved);
        if (!current) return;
        if (Object.keys(labels).length) setDripLabels((previous) => ({ ...previous, ...labels }));
        unresolved = unresolved.filter((id) => !labels[id] && retryable.has(id));
      } catch {
        if (!current) return;
      }
      if (unresolved.some((id) => retryable.has(id)) && attempts < 4) timer = setTimeout(() => void reconcile(), 10_000);
    };
    void reconcile();
    return () => { current = false; if (timer) clearTimeout(timer); };
    // The key captures the fields used above without retriggering on a new array identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [outboundMessageKey, propertyId]);
  const { notes, authorEmails: liveAuthorEmails } = useLeadNotes({
    propertyId,
    initial: noteSnapshot,
    authorEmails,
    currentUserId,
    currentUserEmail,
  });
  const calls = useLeadCallRows({ propertyId, initialRows: callSnapshot });
  const { events: leadEvents, reconciled: eventsReconciled } = useLeadEvents({
    propertyId,
    initial: eventSnapshot,
    serverSnapshot: props.initialEvents,
  });
  useEffect(() => {
    if (!eventsReconciled) return;
    setErrors((previous) =>
      previous.event ? { ...previous, event: null } : previous,
    );
  }, [eventsReconciled]);
  const acquisition = useAcquisitionHistory(
    propertyId,
    props.initialAcquisitionHistory,
  );
  const { calls: normaCalls, ...normaFooter } = useNormaCalls(
    propertyId,
    props.initialNormaCalls,
  );
  const normaHasMore = normaFooter.next !== null;
  const voicemailDrops = props.initialVoicemailDrops ?? EMPTY_VOICEMAIL_DROPS;
  const activity = useMemo(
    () =>
      buildLeadActivitySnapshot(
        messages,
        notes,
        calls,
        leadEvents,
        { ...errors, acquisition: acquisition.error },
        acquisition.page.rows,
        acquisition.page.hasMore,
        voicemailDrops,
        normaCalls,
        normaHasMore,
      ),
    [
      voicemailDrops,
      normaCalls,
      normaHasMore,
      calls,
      errors,
      leadEvents,
      messages,
      notes,
      acquisition.error,
      acquisition.page,
    ],
  );
  const events = activity.events;
  const mostRecentOutboundId = [...messages]
    .reverse()
    .find((message) => message.direction === "outbound")?.id;
  const jitterHref = jitterHost.trim()
    ? `${jitterHost.replace(/\/$/, "")}/history?prospect_id=${propertyId}`
    : null;

  const retry = async (source: SourceName) => {
    if (source === "acquisition") {
      acquisition.retry();
      return;
    }
    if (source === "voicemail" || source === "norma_call") return;
    setRetrying(source);
    const supabase = createClient();
    try {
      if (source === "message") {
        const orFilter = contactId
          ? `property_id.eq.${propertyId},and(contact_id.eq.${contactId},property_id.is.null)`
          : `property_id.eq.${propertyId}`;
        const result = await supabase
          .from("messages")
          .select("*")
          .or(orFilter)
          .order("created_at", { ascending: false })
          .limit(200);
        if (result.error) throw result.error;
        setMessageSnapshot(result.data as Message[]);
      } else if (source === "note") {
        const result = await supabase
          .from("lead_notes")
          .select("*")
          .eq("property_id", propertyId)
          .order("created_at", { ascending: false })
          .limit(200);
        if (result.error) throw result.error;
        setNoteSnapshot(result.data as Note[]);
      } else if (source === "call") {
        const [startedResult, unstartedResult] = await Promise.all([
          supabase
            .from("call_activities")
            .select(CALL_ACTIVITY_WITH_ARTIFACTS)
            .eq("property_id", propertyId)
            .not("started_at", "is", null)
            .order("started_at", { ascending: false })
            .order("id", { ascending: false })
            .limit(20),
          supabase
            .from("call_activities")
            .select(CALL_ACTIVITY_WITH_ARTIFACTS)
            .eq("property_id", propertyId)
            .is("started_at", null)
            .order("created_at", { ascending: false })
            .order("id", { ascending: false })
            .limit(20),
        ]);
        if (startedResult.error) throw startedResult.error;
        if (unstartedResult.error) throw unstartedResult.error;
        setCallSnapshot(
          selectLatestCallActivityRows([
            ...((startedResult.data ??
              []) as unknown as CallActivityRollupRow[]),
            ...((unstartedResult.data ??
              []) as unknown as CallActivityRollupRow[]),
          ]),
        );
      } else {
        const result = await supabase
          .from("lead_events")
          .select(
            "id, property_id, actor_type, actor_id, event_type, payload, created_at",
          )
          .eq("property_id", propertyId)
          .order("created_at", { ascending: false })
          .order("id", { ascending: false })
          .limit(200);
        if (result.error) throw result.error;
        setEventSnapshot((result.data ?? []) as LeadEvent[]);
      }
      setErrors((previous) => ({ ...previous, [source]: null }));
    } catch (error) {
      setErrors((previous) => ({
        ...previous,
        [source]: error instanceof Error ? error.message : "Retry failed",
      }));
    } finally {
      setRetrying(null);
    }
  };

  return (
    <div
      className="min-w-0"
      data-presentation="open-timeline"
      data-testid="lead-activity-timeline"
    >
      {activity.failures.length > 0 ? (
        <div className="mb-3 space-y-2">
          {activity.failures.map(({ source, detail }) => (
            <ActivitySourceFailure
              key={source}
              source={source}
              detail={detail}
              pending={
                source === "acquisition"
                  ? acquisition.pending
                  : retrying === source
              }
              onRetry={retry}
            />
          ))}
        </div>
      ) : null}

      {events.length === 0 ? (
        <div className="text-muted-foreground rounded-lg border border-dashed px-4 py-10 text-center text-sm">
          No messages, notes, calls, or activity yet.
        </div>
      ) : (
        <div className="relative before:absolute before:top-3 before:bottom-3 before:left-[15px] before:w-px before:bg-border/70">
          {events.map((event, index) => {
            const boundary =
              index === activity.trustBoundaryIndex && activity.trustFloor ? (
                <ActivityTrustFloor timestamp={activity.trustFloor} />
              ) : null;
            const muted =
              activity.trustFloor &&
              compareActivityTimestamps(event.timestamp, activity.trustFloor) <
                0
                ? " opacity-60"
                : "";
            if (event.source === "acquisition")
              return (
                <Fragment key={`acquisition:${event.id}`}>
                  {boundary}
                  <div className={`relative pb-4 pl-12${muted}`}>
                    <TimelineDot source="acquisition" />
                    <AcquisitionHistoryCard
                      fact={event.row}
                      actor={
                        event.row.actorId === currentUserId
                          ? "you"
                          : event.row.actorId
                            ? (liveAuthorEmails[event.row.actorId] ??
                              "Unknown teammate")
                            : "System"
                      }
                    />
                  </div>
                </Fragment>
              );
            if (event.source === "message") {
              const previous = events[index - 1];
              const next = events[index + 1];
              const isContinuation =
                index !== activity.trustBoundaryIndex &&
                previous?.source === "message" &&
                previous.row.direction === event.row.direction;
              const isLastInGroup =
                index + 1 === activity.trustBoundaryIndex ||
                next?.source !== "message" ||
                next.row.direction !== event.row.direction;
              return (
                <Fragment key={`message:${event.id}`}>
                  {boundary}
                  <div className={`relative pb-4 pl-12${muted}`}>
                    <TimelineDot source="message" />
                    <MessageBubble
                      message={event.row}
                      isContinuation={isContinuation}
                      isLastInGroup={isLastInGroup}
                      isMostRecentOutbound={event.id === mostRecentOutboundId}
                      presentation="timeline"
                      dripLabel={dripLabels[event.id] ?? null}
                    />
                  </div>
                </Fragment>
              );
            }
            if (event.source === "note") {
              return (
                <Fragment key={`note:${event.id}`}>
                  {boundary}
                  <div className={`relative pb-4 pl-12${muted}`}>
                    <TimelineDot source="note" />
                    <NoteEventCard
                      note={event.row}
                      authorEmail={
                        event.row.author_user_id
                          ? (liveAuthorEmails[event.row.author_user_id] ?? null)
                          : null
                      }
                      isMine={event.row.author_user_id === currentUserId}
                      presentation="timeline"
                    />
                  </div>
                </Fragment>
              );
            }
            if (event.source === "voicemail") {
              return (
                <Fragment key={`voicemail:${event.id}`}>
                  {boundary}
                  <div className={`relative pb-4 pl-12${muted}`}>
                    <TimelineDot source="voicemail" />
                    <VoicemailDropCard row={event.row} />
                  </div>
                </Fragment>
              );
            }
            if (event.source === "norma_call") {
              return (
                <Fragment key={`norma_call:${event.id}`}>
                  {boundary}
                  <div className={`relative pb-4 pl-12${muted}`}>
                    <TimelineDot source="norma_call" />
                    <NormaCallCard
                      call={event.row}
                      recordingOrigin={props.normaRecordingOrigin ?? null}
                    />
                  </div>
                </Fragment>
              );
            }
            if (event.source === "event") {
              return (
                <Fragment key={`event:${event.id}`}>
                  {boundary}
                  <div
                    className={`relative z-10 flex justify-center pb-4${muted}`}
                  >
                    <LeadEventPill
                      event={event.row}
                      authorEmails={liveAuthorEmails}
                      currentUserId={currentUserId}
                      normaRequests={props.normaRequests}
                    />
                  </div>
                </Fragment>
              );
            }
            return (
              <Fragment key={`call:${event.id}`}>
                {boundary}
                <div className={`relative pb-4 pl-12${muted}`}>
                  <TimelineDot source="call" />
                  <CallEventCard row={event.row} jitterHref={jitterHref}>
                    {event.acquisitionDetails?.map((fact) => (
                      <AcquisitionHistoryCard
                        key={fact.id}
                        fact={fact}
                        embedded
                        actor={
                          fact.actorId === currentUserId
                            ? "you"
                            : fact.actorId
                              ? (liveAuthorEmails[fact.actorId] ??
                                "Unknown teammate")
                              : "System"
                        }
                      />
                    ))}
                  </CallEventCard>
                </div>
              </Fragment>
            );
          })}
          {activity.trustFloor && activity.trustBoundaryIndex === -1 ? (
            <ActivityTrustFloor timestamp={activity.trustFloor} />
          ) : null}
        </div>
      )}
      {acquisition.page.hasMore && (
        <Button
          variant="outline"
          disabled={acquisition.pending}
          onClick={acquisition.loadMore}
          className="mt-3"
        >
          Load older outreach and offers
        </Button>
      )}
      <NormaCallsFooter {...normaFooter} />
    </div>
  );
}

export function normalizeLeadActivityEvents(
  messages: Message[],
  notes: Note[],
  calls: CallActivityRollupRow[],
  leadEvents: LeadEvent[],
  acquisition: AcquisitionHistoryFact[] = [],
  voicemailDrops: VoicemailDropTimelineRow[] = [],
  normaCalls: NormaCall[] = [],
): LeadActivityEvent[] {
  const deduplicated = new Map<string, LeadActivityEvent>();
  for (const call of normaCalls) {
    deduplicated.set(`norma_call:${call.id}`, {
      source: "norma_call",
      id: call.id,
      timestamp: call.at,
      row: call,
    });
  }
  for (const drop of voicemailDrops) {
    deduplicated.set(`voicemail:${drop.id}`, {
      source: "voicemail",
      id: drop.id,
      timestamp: drop.completed_at ?? drop.queued_at ?? drop.created_at,
      row: drop,
    });
  }
  for (const message of messages) {
    deduplicated.set(`message:${message.id}`, {
      source: "message",
      id: message.id,
      timestamp: message.created_at,
      row: message,
    });
  }
  for (const note of notes) {
    deduplicated.set(`note:${note.id}`, {
      source: "note",
      id: note.id,
      timestamp: note.created_at,
      row: note,
    });
  }
  for (const call of calls) {
    deduplicated.set(`call:${call.id}`, {
      source: "call",
      id: call.id,
      timestamp: call.started_at ?? call.created_at,
      row: call,
    });
  }
  const loadedOffers = new Set(
    acquisition.filter((f) => f.kind === "offer").map((f) => f.id),
  );
  for (const event of leadEvents) {
    const payload = event.payload;
    if (
      event.event_type === "my_leads_workflow" &&
      payload &&
      typeof payload === "object" &&
      !Array.isArray(payload) &&
      payload.operation === "log_acquisition_offer" &&
      typeof payload.offerId === "string" &&
      loadedOffers.has(payload.offerId)
    )
      continue;
    deduplicated.set(`event:${event.id}`, {
      source: "event",
      id: event.id,
      timestamp: event.created_at,
      row: event,
    });
  }

  const loadedCalls = new Set(calls.map((c) => c.id));
  for (const fact of acquisition) {
    if (
      fact.kind === "attempt" &&
      fact.source === "sandra" &&
      fact.callActivityId &&
      loadedCalls.has(fact.callActivityId)
    ) {
      const callEvent = deduplicated.get(`call:${fact.callActivityId}`);
      if (callEvent?.source === "call")
        callEvent.acquisitionDetails = [
          ...(callEvent.acquisitionDetails ?? []),
          fact,
        ];
      continue;
    }
    deduplicated.set(`acquisition:${fact.kind}:${fact.id}`, {
      source: "acquisition",
      id: `${fact.kind}:${fact.id}`,
      timestamp: fact.at,
      row: fact,
    });
  }
  const sourceOrder: Record<SourceName, number> = {
    message: 0,
    note: 1,
    call: 2,
    norma_call: 3,
    event: 4,
    acquisition: 5,
    voicemail: 6,
  };
  return [...deduplicated.values()].sort(
    (a, b) =>
      compareActivityTimestamps(b.timestamp, a.timestamp) ||
      sourceOrder[a.source] - sourceOrder[b.source] ||
      a.id.localeCompare(b.id),
  );
}

export function selectLatestCallActivityRows(
  rows: CallActivityRollupRow[],
): CallActivityRollupRow[] {
  return [...rows]
    .sort((a, b) => {
      const aTime = a.started_at ?? a.created_at;
      const bTime = b.started_at ?? b.created_at;
      return (
        compareActivityTimestamps(bTime, aTime) || b.id.localeCompare(a.id)
      );
    })
    .slice(0, 20);
}

export function buildLeadActivitySnapshot(
  messages: Message[],
  notes: Note[],
  calls: CallActivityRollupRow[],
  leadEvents: LeadEvent[],
  errors: Partial<Record<SourceName, string | null>>,
  acquisition: AcquisitionHistoryFact[] = [],
  acquisitionHasMore = false,
  voicemailDrops: VoicemailDropTimelineRow[] = [],
  normaCalls: NormaCall[] = [],
  normaHasMore = false,
) {
  const sourceOrder: SourceName[] = [
    "message",
    "note",
    "call",
    "event",
    "acquisition",
  ];
  const boundedCutoffs = [
    acquisitionHasMore
      ? acquisition.map((f) => f.at).sort(compareActivityTimestamps)[0]
      : null,
    normaHasMore
      ? normaCalls.map((c) => c.at).sort(compareActivityTimestamps)[0]
      : null,
    messages.length >= 200 ? messages[0]?.created_at : null,
    notes.length >= 200 ? notes[0]?.created_at : null,
    calls.length >= 20
      ? calls.reduce<string | null>((oldest, call) => {
          const timestamp = call.started_at ?? call.created_at;
          return oldest === null ||
            compareActivityTimestamps(timestamp, oldest) < 0
            ? timestamp
            : oldest;
        }, null)
      : null,
    leadEvents.length >= 200
      ? leadEvents.reduce<string | null>((oldest, event) => {
          return oldest === null ||
            compareActivityTimestamps(event.created_at, oldest) < 0
            ? event.created_at
            : oldest;
        }, null)
      : null,
  ].filter((timestamp): timestamp is string => Boolean(timestamp));
  const trustFloor =
    boundedCutoffs.sort((a, b) => compareActivityTimestamps(b, a))[0] ?? null;
  const events = normalizeLeadActivityEvents(
    messages,
    notes,
    calls,
    leadEvents,
    acquisition,
    voicemailDrops,
    normaCalls,
  );
  return {
    events,
    trustFloor,
    trustBoundaryIndex:
      trustFloor === null
        ? -1
        : events.findIndex(
            (event) =>
              compareActivityTimestamps(event.timestamp, trustFloor) < 0,
          ),
    failures: sourceOrder.flatMap((source) => {
      const detail = errors[source];
      return detail ? [{ source, detail }] : [];
    }),
  };
}

function TimelineDot({ source }: { source: SourceName }) {
  const icon =
    source === "message" ? (
      <MessageSquareIcon className="size-3.5" />
    ) : source === "note" ? (
      <NotebookPenIcon className="size-3.5" />
    ) : source === "voicemail" ? (
      <VoicemailIcon className="size-3.5" />
    ) : (
      <PhoneCallIcon className="size-3.5" />
    );
  return (
    <span
      className="border-border bg-background absolute top-0 left-0 z-10 flex size-[30px] items-center justify-center rounded-full border"
      aria-hidden
    >
      {icon}
    </span>
  );
}

function ActivityTrustFloor({ timestamp }: { timestamp: string }) {
  return (
    <div
      className="relative z-10 my-4 flex items-center gap-2 text-[10px] font-bold tracking-wide text-muted-foreground uppercase before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border"
      data-testid="lead-activity-trust-floor"
      data-timestamp={timestamp}
    >
      <span className="max-w-[70%] text-center">
        Recent merged window · older source rows may be incomplete
      </span>
    </div>
  );
}

function ActivitySourceFailure({
  source,
  detail,
  pending,
  onRetry,
}: {
  source: SourceName;
  detail: string;
  pending: boolean;
  onRetry: (source: SourceName) => void;
}) {
  const label =
    source === "message"
      ? "Messages"
      : source === "note"
        ? "Notes"
        : source === "call"
          ? "Calls"
          : source === "acquisition"
            ? "Outreach and offers"
            : source === "voicemail"
              ? "Voicemails"
              : "Activity";
  return (
    <div
      className="border-destructive/40 bg-destructive/5 flex flex-col gap-3 rounded-lg border p-3 sm:flex-row sm:items-center sm:justify-between"
      role="alert"
      data-testid={`lead-${source}-source-failure`}
    >
      <div className="flex min-w-0 gap-2">
        <AlertTriangleIcon className="text-destructive mt-0.5 size-4 shrink-0" />
        <div className="min-w-0">
          <p className="text-sm font-bold">{label} did not load</p>
          <p className="text-muted-foreground break-words text-xs">{detail}</p>
        </div>
      </div>
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={pending}
        onClick={() => onRetry(source)}
        className="min-h-9"
      >
        <RotateCcwIcon className="size-3.5" />
        {pending ? "Retrying…" : `Retry ${label.toLowerCase()}`}
      </Button>
    </div>
  );
}

const EMPTY_VOICEMAIL_DROPS: VoicemailDropTimelineRow[] = [];

function VoicemailDropCard({ row }: { row: VoicemailDropTimelineRow }) {
  const { title, detail } = voicemailDropTimelineText(row);
  const at = row.completed_at ?? row.queued_at ?? row.created_at;
  return (
    <div
      className="bg-card rounded-lg border px-3 py-2 text-sm"
      data-testid="lead-voicemail-drop"
      data-status={row.status}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className={`font-semibold${row.status === "failed" ? " text-destructive" : ""}`}>{title}</p>
        <time className="text-muted-foreground text-xs" dateTime={at}>
          {new Date(at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
        </time>
      </div>
      {detail ? <p className="text-muted-foreground text-xs">{detail}</p> : null}
      {hasProofOfDelivery({
        proof_url: row.proof_url,
        proof_url_at: row.proof_url_at ?? null,
        completed_at: row.completed_at,
        proof_storage_path: row.proof_storage_path ?? null,
      }) ? (
        <a
          href={`/api/voicemail-drops/${encodeURIComponent(row.id)}/proof`}
          target="_blank"
          rel="noreferrer noopener"
          className="text-xs underline"
        >
          Proof of delivery
        </a>
      ) : null}
    </div>
  );
}
