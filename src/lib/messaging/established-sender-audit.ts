/**
 * Pure rules for the established-sender rollout audit (no I/O). The operator script
 * `scripts/audit-established-sender.ts` does the reading.
 *
 * The audit reads what the resolver recorded on each row (`metadata.senderSource`,
 * `metadata.senderEvidenceId`). It never rebuilds what the resolver saw: a send can land between
 * resolution and insert, and receipts later change a row's status and `sent_at`. Whatever the
 * recorded evidence cannot settle is `reconcile`, for a person to look at.
 */
import { normalizePhone } from "@/lib/csv/normalize";

export type AuditedRow = {
  id: string;
  from_address: string | null;
  to_address: string | null;
  created_at: string;
  campaign_id: string | null;
  metadata: unknown;
};

/** An outbound row to the same seller phone. */
export type AuditOutboundRow = {
  id: string;
  from_address: string | null;
  status: string;
  sent_at: string | null;
  created_at: string;
  isRep: boolean;
  /** `from_address` has a sender catalog row for the org, whatever that row's status. */
  inCatalog: boolean;
};

/** An inbound row for the same contact + property + seller phone. */
export type AuditInboundRow = { to_address: string | null; created_at: string };

export type AuditContext = {
  /** Every outbound row to the phone; may include the audited row itself. */
  outbound: readonly AuditOutboundRow[];
  inbound: readonly AuditInboundRow[];
  defaultSender: string;
};

export type AuditVerdict = "consistent" | "wrong" | "reconcile";
export type AuditResult = { verdict: AuditVerdict; reason: string };

const AUTOMATIC_GENERATORS = new Set<unknown>(["sequence_tick", "norma_precall"]);

function metadataRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

const canonical = (phone: string | null): string | null => normalizePhone(phone) ?? phone;

/** Postgres timestamps carry microseconds, which `Date` drops. */
function micros(timestamp: string): number {
  const fraction = /\.(\d+)/.exec(timestamp)?.[1] ?? "";
  return Date.parse(timestamp.replace(/\.\d+/, "")) * 1_000 + Number(fraction.slice(0, 6).padEnd(6, "0"));
}

export function isAutomaticSend(row: Pick<AuditedRow, "campaign_id" | "metadata">): boolean {
  if (row.campaign_id !== null) return false;
  const metadata = metadataRecord(row.metadata);
  return AUTOMATIC_GENERATORS.has(metadata.generated_by)
    || metadata.kind === "seller_appointment_reminder"
    || metadata.senderMode === "auto";
}

function isCandidate(row: AuditOutboundRow): boolean {
  return row.from_address !== null && !row.isRep && row.inCatalog;
}

/**
 * Plan §4.1. E1: last actually sent, by `sent_at ?? created_at`. E2, only when nothing was sent:
 * last attempted, by `created_at`. Ties: `created_at` desc, then `id` desc.
 */
export function rankEstablishedSender<T extends AuditOutboundRow>(
  rows: readonly T[],
): { row: T; tier: "E1" | "E2" } | null {
  const candidates = rows.filter(isCandidate);
  const sent = candidates.filter((r) => r.status === "sent" || r.status === "delivered");
  const tier = sent.length > 0 ? "E1" : "E2";
  const rankedAt = (r: T) => micros(tier === "E1" ? (r.sent_at ?? r.created_at) : r.created_at);
  const [row] = (tier === "E1" ? sent : candidates).sort((a, b) =>
    rankedAt(b) - rankedAt(a)
    || micros(b.created_at) - micros(a.created_at)
    || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0));
  return row ? { row, tier } : null;
}

/** Plan §11 step 5. Only for rows where `isAutomaticSend` is true. */
export function classifyAutomaticSend(row: AuditedRow, ctx: AuditContext): AuditResult {
  if (!isAutomaticSend(row)) throw new Error(`Row ${row.id} is outside the audited population`);
  const metadata = metadataRecord(row.metadata);
  const source = metadata.senderSource;
  const from = canonical(row.from_address);
  const createdAt = micros(row.created_at);

  if (typeof source !== "string" || !source) {
    return { verdict: "wrong", reason: "automatic send has no senderSource stamp" };
  }

  if (source === "established") {
    const evidenceId = metadata.senderEvidenceId;
    const evidence = ctx.outbound.find((r) => r.id === evidenceId);
    if (!evidence) {
      return { verdict: "wrong", reason: `evidence row ${String(evidenceId ?? "(none)")} not found for this phone` };
    }
    return from !== null && canonical(evidence.from_address) === from
      ? { verdict: "consistent", reason: `matches evidence row ${evidence.id}` }
      : {
          verdict: "wrong",
          reason: `sent from ${from ?? "(none)"} but evidence row ${evidence.id} is from ${evidence.from_address ?? "(none)"}`,
        };
  }

  if (source === "default") {
    if (from !== canonical(ctx.defaultSender)) {
      return { verdict: "reconcile", reason: `stamped default but sent from ${from ?? "(none)"}` };
    }
    const earlier = rankEstablishedSender(
      ctx.outbound.filter((r) => r.id !== row.id && micros(r.created_at) < createdAt),
    );
    return earlier
      ? {
          verdict: "reconcile",
          reason: `default used, but earlier history now ranks ${earlier.row.from_address} (${earlier.tier}, row ${earlier.row.id})`,
        }
      : { verdict: "consistent", reason: "no earlier candidate history" };
  }

  if (source === "sticky") {
    return from !== null && ctx.inbound.some((r) => canonical(r.to_address) === from && micros(r.created_at) < createdAt)
      ? { verdict: "consistent", reason: "earlier inbound to this number" }
      : { verdict: "reconcile", reason: "stamped sticky but no earlier inbound to this number" };
  }

  return { verdict: "reconcile", reason: `unexpected senderSource "${source}" on an automatic send` };
}

export type SkippedRun = { failure_reason: string | null; pause_reason: string | null };

/**
 * Splits skipped drip steps into the ones to list and the rest. The tick skips a run whose
 * established number is unavailable WITHOUT a failure reason and records why only on the
 * enrollment, as its pause reason (`ESTABLISHED_SENDER_PAUSE_REASON` in sequences/tick.ts).
 */
export function splitSkippedRuns<T extends SkippedRun>(
  runs: readonly T[],
): { senderUnavailable: T[]; withFailureReason: T[]; rest: T[] } {
  const senderUnavailable: T[] = [];
  const withFailureReason: T[] = [];
  const rest: T[] = [];
  for (const run of runs) {
    if (run.pause_reason === "established_sender_unavailable") senderUnavailable.push(run);
    else if (run.failure_reason !== null) withFailureReason.push(run);
    else rest.push(run);
  }
  return { senderUnavailable, withFailureReason, rest };
}

/** `norma_call_requests.precall_sms_status` is stored as `<status>:<detail>` (norma/dispatch.ts). */
export function isUnsentPrecall(status: string | null): boolean {
  return /^(refused|failed)(:|$)/.test(status ?? "");
}

export type PreflipRow = AuditOutboundRow & { to_address: string; campaign_id: string | null };

export type PreflipReport = {
  /** §11 step 3a: phones whose established sender is not the default. */
  differing: { phone: string; sender: string; tier: "E1" | "E2"; evidenceId: string }[];
  /** §11 step 3b: queued/paused campaign-less rows stamped with another number. */
  waiting: { id: string; status: string; stamped: string | null; sender: string }[];
  /** §11 step 3c: catalog status of every number that is someone's established sender. */
  senders: { sender: string; status: string; phones: number }[];
};

export function buildPreflipReport(
  rows: readonly PreflipRow[],
  catalogStatus: ReadonlyMap<string, string>,
  defaultSender: string,
): PreflipReport {
  const byPhone = new Map<string, PreflipRow[]>();
  for (const row of rows) {
    const group = byPhone.get(row.to_address);
    if (group) group.push(row);
    else byPhone.set(row.to_address, [row]);
  }
  const report: PreflipReport = { differing: [], waiting: [], senders: [] };
  const phonesPerSender = new Map<string, number>();
  for (const [phone, group] of byPhone) {
    const best = rankEstablishedSender(group);
    if (!best) continue;
    const sender = best.row.from_address!;
    phonesPerSender.set(sender, (phonesPerSender.get(sender) ?? 0) + 1);
    if (canonical(sender) !== canonical(defaultSender)) {
      report.differing.push({ phone, sender, tier: best.tier, evidenceId: best.row.id });
    }
    for (const row of group) {
      if ((row.status === "queued" || row.status === "paused") && row.campaign_id === null && !row.isRep
          && canonical(row.from_address) !== canonical(sender)) {
        report.waiting.push({ id: row.id, status: row.status, stamped: row.from_address, sender });
      }
    }
  }
  report.senders = [...phonesPerSender].map(([sender, phones]) => ({
    sender, phones, status: catalogStatus.get(sender) ?? "missing",
  }));
  return report;
}
