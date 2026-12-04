import type { SlackBlock, ThreadLookup, ThreadMessage } from "./slack-thread";

export type AlertChannel = "slack" | "sms" | "email";
export type AlertStage = "first" | "nudge_1h" | "digest";
export type DeliveryStatus = "pending" | "sending" | "sent" | "failed" | "skipped";

/** A hold reduced to what an alert may carry: ids, first name, age. Never message text or address. */
export type HoldInfo = {
  /**
   * `${property_id}:${reason key}`. Deliberately NOT keyed on the hold's start
   * time: that moves whenever the oldest underlying item resolves, which would
   * re-alert a hold nobody touched. Recipient, channel and stage complete the
   * unique key in hold_alert_deliveries.
   */
  holdKey: string;
  propertyId: string;
  since: string | null;
  /** When the hold began (oldest reliable start); null = nothing reliable known (pre-watermark activity is silent). */
  startedAt: string | null;
  /** First name (or "Unknown ···1234"), from the page's label loader. */
  name: string;
  /** Short human reason for the hold ("price talk"); never message text. */
  reasonLabel: string;
  /** Hot seller (lib/hot-sellers/hot.ts), nothing else. Only hot holds ping. */
  hot: boolean;
  /** The flag reason itself is hot. */
  flagHot?: boolean;
  /** The hold's run (latest) is hot by its own outcome/reason. */
  runHot?: boolean;
  runInbound?: string | null;
  /** The hold's run reason (to recognise a failed hand-off whose flag write no-oped). */
  runReason?: string | null;
  runStartedAt?: string | null;
  /** The hold's reason key (its flag reason, else its sources). */
  reasonKey?: string;
  /** When the hold's flag was set (properties.last_ai_escalation_at): the hot hold's alert key and cutoff time. */
  flagAt?: string | null;
};

export type Recipient = { userId: string; role: "owner" | "member" };

/** A hot seller handed to Jarrad on My Leads (lead_events 'assigned', source hot_seller_handoff). */
export type HotPromotion = {
  /** null only for kind "ambiguous_thread" (the reply has no property yet). */
  propertyId: string | null;
  /** Who the lead was assigned to: the one recipient of this promotion's alerts. */
  assigneeUserId: string;
  /** First name (or "Unknown sender"); never message text or address. */
  name: string;
  /** When the hot inbound text arrived (messages.created_at): the cutoff and watermark test this, not the event row time. */
  assignedAt: string;
  /** handoff = Sandra put the lead on My Leads; hot_text = his lead already, a new hot text. */
  kind?: "handoff" | "hot_text" | "hot_failed" | "lead_reply" | "selling_opportunity" | "routing_v2_alert" | "ambiguous_thread";
  /** lead_reply: the inbound text this alert is about (dedupes against hot alerts on the same text). */
  inboundId?: string;
  /** hot_text on a lead that already needs a person: may be unassigned. */
  heldLead?: boolean;
  /** hot_failed: the hold reason it carries (for the existing hold alert copy). */
  reason?: string;
  /** Property address (record data, never seller text); used by the hot_text alert. */
  address?: string | null;
  /** Delivery key: hot_handoff:<inbound> or hot_text:<inbound>. */
  key: string;
  /** Routing v2 owner alert: the outbox row whose delivery gate must pass before each send. */
  outboxId?: string;
  /** routing_v2_alert: the approved v2 alert label (V2_ALERT_LABELS). */
  label?: string;
  /** ambiguous_thread: app-relative link. `/leads/<property last texted>`; only when none is known, `/messages?thread=<conversation>` or `/messages?filter=unknown`. */
  linkPath?: string;
  /** ambiguous_thread: re-surfaced from an unfinished delivery row; exempt from the since/lookback filters. */
  drained?: boolean;
};

export type DeliveryRow = {
  id: string;
  orgId: string;
  propertyId: string | null;
  holdKey: string;
  recipientUserId: string;
  channel: AlertChannel;
  stage: AlertStage;
  status: DeliveryStatus;
  attempts: number;
  lastError: string | null;
  createdAt: string;
};

export type EnsureInput = {
  orgId: string;
  propertyId: string | null;
  holdKey: string;
  recipientUserId: string;
  channel: AlertChannel;
  stage: AlertStage;
};

export type ChannelResult =
  | { status: "sent" }
  | { status: "skipped"; reason: string }
  /** `terminal`: delivery is ambiguous (may have been transmitted); never retry. */
  | { status: "failed"; error: string; terminal?: boolean };

/** One hourly cap bucket: Slack per recipient, SMS per org. */
export type CapBucket = {
  orgId: string;
  channel: AlertChannel;
  /** null = the whole org (SMS). */
  recipientUserId: string | null;
  cap: number;
  sinceIso: string;
};

export interface DeliveryStore {
  /**
   * The org's alert watermark. Inserts `alerts_since = nowIso` when the org has
   * none (insert ... on conflict do nothing) and reports `created: true` for the
   * run that inserted it; that run sends nothing.
   */
  getOrInitAlertsSince(orgId: string, nowIso: string): Promise<{ alertsSince: string; created: boolean }>;
  /**
   * The org's lead-reply watermark (hold_alert_settings.lead_replies_since).
   * Set to nowIso by the first pass that runs lead-reply alerts (only if still
   * null), so turning the feature on never sends a burst of old texts.
   */
  getOrInitLeadRepliesSince(orgId: string, nowIso: string): Promise<string>;
  /**
   * Ambiguous-thread alert watermark (hold_alert_settings.ambiguous_thread_alerts_since):
   * set to nowIso by the first pass with the feature on (only if still null). Throws
   * when the column is missing (migration not applied): that pass skips the feature.
   */
  getOrInitAmbiguousThreadAlertsSince(orgId: string, nowIso: string): Promise<string>;
  /** insert ... on conflict do nothing, then return the row for the unique key. */
  ensure(input: EnsureInput): Promise<DeliveryRow>;
  /**
   * Atomic claim: update ... set status = 'sending', sending_at = now(),
   * attempts = attempts + 1 where id = row.id and status in ('pending','failed')
   * and attempts = row.attempts. The row is 'sending' BEFORE the provider call,
   * so a crash leaves a row that is never resent. False when another run got
   * there first or the row is no longer claimable.
   */
  claim(row: DeliveryRow): Promise<boolean>;
  /**
   * Atomic cap reservation + claim (hold_alert_claim_with_cap): counts sent +
   * sending rows in the bucket under a per-bucket lock and claims only if
   * under the cap. 'capped' leaves the row untouched.
   */
  claimWithCap(row: DeliveryRow, cap: CapBucket): Promise<"claimed" | "capped" | "lost">;
  /**
   * Rows stuck in 'sending' since before `cutoffIso` (the run died mid-send)
   * become terminal failed:interrupted. They are never resent: the provider may
   * already have delivered. Returns how many were swept.
   */
  failInterrupted(cutoffIso: string): Promise<number>;
  /** When the SENT delivery for this (hold, recipient, channel, stage) went out; null when there is none. */
  sentAt(q: { holdKey: string; recipientUserId: string; channel: AlertChannel; stage: AlertStage }): Promise<string | null>;
  /**
   * Archive-on-clear. Delivery rows (per-hold, so property_id is set) whose
   * property is not in `openPropertyIds` get `hold_key = hold_key || ':closed:' || id`
   * so a hold that re-opens later is a new key and alerts again. One guarded
   * update per row (idempotent, safe to crash and repeat). Digest rows
   * (property_id null) and already-archived rows are never touched. Returns the
   * number archived. With `candidatePropertyIds`, only rows for those properties
   * are considered (candidates minus open).
   */
  archiveClosed(orgId: string, openPropertyIds: readonly string[], candidatePropertyIds?: readonly string[]): Promise<number>;
  /**
   * Distinct property ids that have live (non-archived) per-hold delivery rows.
   * `complete` is false when the paging cap was hit: an incomplete list must not
   * be used to decide anything closed.
   */
  deliveredPropertyIds(orgId: string): Promise<{ ids: string[]; complete: boolean }>;
  /** Undo a claim that went over a cap: 'sending' → 'pending', attempts - 1. */
  release(id: string): Promise<void>;
  markSent(id: string): Promise<void>;
  markSkipped(id: string, reason: string): Promise<void>;
  /** attempts was already incremented by claim(); `terminal` pins attempts at the max. */
  markFailed(id: string, error: string, terminal?: boolean): Promise<void>;
  countSentSince(q: {
    orgId: string;
    channel: AlertChannel;
    recipientUserId?: string;
    sinceIso: string;
  }): Promise<number>;
}

export type EmailMessage = { subject: string; text: string };

export interface HoldAlertDeps {
  now(): Date;
  store: DeliveryStore;
  /** App base URL without trailing slash. */
  baseUrl: string;
  /** HOLD_ALERT_EMAIL_ENABLED === "1". When false no digest rows are created. */
  emailEnabled: boolean;
  /**
   * Alertable holds only (property known, informational holds removed), and only
   * for leads with activity at/after `alertsSince` (looked up directly, not
   * through the page's hold window). `complete` is false when a source query failed.
   */
  loadHolds(orgId: string, alertsSince: string): Promise<{ holds: HoldInfo[]; complete: boolean }>;
  /**
   * Which of these properties are held right now. null = a lookup failed, so
   * nothing may be treated as closed.
   */
  loadHeldPropertyIds(orgId: string, propertyIds: readonly string[]): Promise<Set<string> | null>;
  /**
   * Hot promotions (lead handed to Jarrad) at/after `alertsSince`. `complete`
   * false when the lookup failed or was capped.
   */
  loadHotPromotions(orgId: string, alertsSince: string): Promise<{ promotions: HotPromotion[]; complete: boolean }>;
  /** Every inbound text on a My Leads lead (kind lead_reply). Optional: absent → none. */
  loadLeadReplies?(orgId: string, alertsSince: string): Promise<{ promotions: HotPromotion[]; complete: boolean }>;
  /**
   * Replies threading could not tie to one property (kind ambiguous_thread), plus
   * unfinished ambiguous_thread:* delivery pairs to drain. Defined only when
   * HOLD_ALERT_AMBIGUOUS_THREAD_ENABLED=1; absent = feature off, nothing read or written.
   */
  loadAmbiguousThreadAlerts?(orgId: string, since: string): Promise<{ promotions: HotPromotion[]; complete: boolean }>;
  /**
   * Routing v2 send-time check for `selling_opportunity` alerts only: re-reads the v2
   * flags + canary eligibility right before the Slack/SMS send. Absent or false = not sent.
   * Never consulted for any other alert kind.
   */
  v2OpportunityStillAllowed?(orgId: string, propertyId: string, inboundId: string | undefined): Promise<boolean>;
  /** Routing v2 outbox alert gate (claim -> authorize -> provider-boundary check); "ok" = send. */
  v2OutboxAlertGate?(outboxId: string, key: string): Promise<string>;
  /** The org's hot-seller owner (Jarrad); null when it cannot be told apart (then no hot hold alerts: fail closed). */
  loadHotOwner(orgId: string): Promise<string | null>;
  /** Active owner + acquisitions members. */
  loadRecipients(orgId: string): Promise<Recipient[]>;
  /**
   * Re-reads the membership right before each send. `requireOwner` also
   * re-confirms role = owner at send time (the SMS path).
   */
  isRecipientAuthorized(orgId: string, userId: string, opts?: { requireOwner?: boolean }): Promise<boolean>;
  /**
   * Recent SMS thread with the seller for the Slack alert blocks (Slack only).
   * Optional: absent or throwing -> the alert still goes with just the linked headline.
   */
  loadSlackThread?(orgId: string, lookup: ThreadLookup): Promise<ThreadMessage[]>;
  /** `blocks`: optional Block Kit blocks; `text` stays the notification/fallback text. */
  sendSlack(userId: string, text: string, blocks?: SlackBlock[]): Promise<ChannelResult>;
  sendSms(userId: string, text: string): Promise<ChannelResult>;
  sendEmail(userId: string, message: EmailMessage, opts?: { idempotencyKey?: string }): Promise<ChannelResult>;
}

export type OrgAlertSummary = {
  holds: number;
  sent: number;
  skipped: number;
  failed: number;
  /** Rows already sent/skipped/exhausted, or claimed by a concurrent run. */
  untouched: number;
  /** Over a cap: left pending for the next run, not skipped. */
  deferred: number;
  /** Rows swept from 'sending' to failed:interrupted (a previous run died mid-send). */
  interrupted: number;
  /** Delivery rows archived because their hold closed (a re-open alerts again). */
  archived: number;
  /** Ran out of the time budget; remaining rows are picked up next run. */
  budgetExhausted: boolean;
  /** Hot holds or promotions existed but Jarrad could not be identified: none were sent (fail closed). */
  hotOwnerUnknown: boolean;
};

/**
 * The alert route's maxDuration, in ms (keep equal to `maxDuration` in
 * src/app/api/cron/hold-alerts/route.ts; a test enforces it). A delivery still
 * 'sending' after this long belongs to a run that no longer exists.
 */
export const ROUTE_MAX_DURATION_MS = 60_000;

/** A delivery is retried while failed with fewer attempts than this. */
export const MAX_ATTEMPTS = 3;
