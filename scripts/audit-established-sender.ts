#!/usr/bin/env tsx
/**
 * READ-ONLY audit for the established-sender rollout (local-number follow-ups plan §11 steps 3
 * and 5). It only SELECTs: no writes, no RPCs, no provider calls.
 *
 *   npx tsx scripts/audit-established-sender.ts --since <ISO time> --org <uuid> --default <E.164> \
 *     [--mode preflip]
 *
 * Default mode checks every automatic text since the time and lists attempts that never wrote a
 * message. `--mode preflip` prints the four lists to review before the flag is turned on.
 *
 * Reads NEXT_PUBLIC_SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY (createAdminClient). Seller phones are
 * printed as their last four digits plus a message id; message bodies are never read.
 *
 * Exit codes: 0 clean; 1 at least one "wrong" row, or the script failed; 2 no "wrong" rows, but a
 * list could not be read and must be checked by hand.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { normalizePhone } from "../src/lib/csv/normalize";
import {
  buildPreflipReport,
  classifyAutomaticSend,
  isAutomaticSend,
  isUnsentPrecall,
  splitSkippedRuns,
  type AuditedRow,
  type AuditInboundRow,
  type AuditOutboundRow,
  type AuditVerdict,
  type PreflipRow,
} from "../src/lib/messaging/established-sender-audit";
import { adminClientTargetUrl, createAdminClient } from "../src/lib/supabase/admin";

const PAGE = 1_000;
const CHUNK = 50;
const PROVIDER = "sendillo";
const DAY_MS = 24 * 60 * 60 * 1_000;

type Options = { since: string; orgId: string; defaultSender: string; preflip: boolean };
type PageResult = PromiseLike<{ data: unknown; error: { message: string } | null }>;
type MessageRow = AuditedRow & {
  status: string;
  sent_at: string | null;
  provider: string | null;
  contact_id: string | null;
  property_id: string | null;
};
type StepRun = {
  id: string;
  enrollment_id: string;
  run_at: string | null;
  skipped_reason: string | null;
  failure_reason: string | null;
  attempt_outcome: string;
  message_id: string | null;
  sequence_enrollments: { pause_reason: string | null };
};
type PrecallAuditRow = { id: string; precall_sms_status: string | null; created_at: string; updated_at: string };
type Enrollment = { id: string; contact_id: string | null; next_run_at: string | null };
type ReminderRow = Record<string, unknown> & { id: string; contact_id: string | null };

function usage(): never {
  throw new Error(
    "Usage: tsx scripts/audit-established-sender.ts --since <ISO time with zone> --org <uuid> --default <E.164> [--mode preflip]",
  );
}

function parseOptions(argv: string[]): Options {
  const values = new Map<string, string>();
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i]!;
    const value = argv[i + 1];
    if (!["--since", "--org", "--default", "--mode"].includes(key) || !value || values.has(key)) usage();
    values.set(key, value);
  }
  const since = values.get("--since") ?? "";
  const orgId = values.get("--org") ?? "";
  const defaultSender = values.get("--default") ?? "";
  const mode = values.get("--mode");
  if (!/^\d{4}-\d{2}-\d{2}T.*(Z|[+-]\d{2}:?\d{2})$/.test(since) || Number.isNaN(Date.parse(since))) usage();
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(orgId)) usage();
  if (!/^\+[1-9]\d{7,14}$/.test(defaultSender)) usage();
  if (mode !== undefined && mode !== "preflip") usage();
  return { since: new Date(since).toISOString(), orgId, defaultSender, preflip: mode === "preflip" };
}

/** Pages by id, so rows inserted while reading cannot shift a page. */
async function readAll<T extends { id: string }>(label: string, page: (afterId: string | null) => PageResult): Promise<T[]> {
  const rows: T[] = [];
  for (;;) {
    const { data, error } = await page(rows.at(-1)?.id ?? null);
    if (error) throw new Error(`${label} read: ${error.message}`);
    const batch = (data ?? []) as T[];
    rows.push(...batch);
    if (batch.length < PAGE) return rows;
  }
}

function chunks<T>(values: T[]): T[][] {
  const result: T[][] = [];
  for (let i = 0; i < values.length; i += CHUNK) result.push(values.slice(i, i + CHUNK));
  return result;
}

const mask = (phone: string) => `***${phone.slice(-4)}`;
const isRep = (metadata: unknown) => metadata !== null && typeof metadata === "object" && "repSms" in metadata;

function printList(title: string, lines: string[]): void {
  console.log(`\n${title}: ${lines.length}`);
  for (const line of lines) console.log(`  ${line}`);
}

async function loadCatalog(db: SupabaseClient, orgId: string): Promise<Map<string, string>> {
  const rows = await readAll<{ id: string; phone_e164: string; status: string }>("sender catalog", (after) => {
    let q = db.from("provider_sender_numbers").select("id, phone_e164, status")
      .eq("org_id", orgId).eq("provider", PROVIDER).order("id").limit(PAGE);
    if (after) q = q.gt("id", after);
    return q;
  });
  return new Map(rows.map((r) => [r.phone_e164, r.status]));
}

/** Every outbound Sendillo text, for the whole org or for the given seller phones. */
async function loadOutbound(
  db: SupabaseClient, orgId: string, catalog: Map<string, string>, phones: string[] | null,
): Promise<PreflipRow[]> {
  const rows = await readAll<MessageRow>("outbound history", (after) => {
    let q = db.from("messages")
      .select("id, from_address, to_address, status, sent_at, created_at, campaign_id, metadata")
      .eq("org_id", orgId).eq("channel", "sms").eq("direction", "outbound").eq("provider", PROVIDER)
      .not("to_address", "is", null).order("id").limit(PAGE);
    if (phones) q = q.in("to_address", phones);
    if (after) q = q.gt("id", after);
    return q;
  });
  return rows.map((r) => ({
    id: r.id,
    from_address: r.from_address,
    to_address: r.to_address!,
    status: r.status,
    sent_at: r.sent_at,
    created_at: r.created_at,
    campaign_id: r.campaign_id,
    isRep: isRep(r.metadata),
    inCatalog: r.from_address !== null && catalog.has(r.from_address),
  }));
}

/**
 * For tables the service role may be refused. `seller_appointment_reminders` grants it no direct
 * access (migration 20261005170000), so that read is expected to fail. A refusal is printed with
 * the SQL to run by hand, and the script exits 2: an unread list must not look like a clean one.
 */
async function readOrPrintSql<T extends { id: string }>(
  label: string, title: string, sql: string, page: (afterId: string | null) => PageResult,
): Promise<T[] | null> {
  try {
    return await readAll<T>(label, page);
  } catch (error) {
    console.log(`\n${title}: NOT CHECKED (${error instanceof Error ? error.message : String(error)})`);
    console.log(`  Run this read-only SQL as the database owner:\n  ${sql}`);
    process.exitCode = 2;
    return null;
  }
}

async function audit(db: SupabaseClient, opts: Options): Promise<void> {
  const catalog = await loadCatalog(db, opts.orgId);
  const recent = await readAll<MessageRow>("recent texts", (after) => {
    let q = db.from("messages")
      .select("id, from_address, to_address, status, sent_at, created_at, campaign_id, metadata, provider, contact_id, property_id")
      .eq("org_id", opts.orgId).eq("channel", "sms").eq("direction", "outbound")
      .is("campaign_id", null).gte("created_at", opts.since).order("id").limit(PAGE);
    if (after) q = q.gt("id", after);
    return q;
  });
  const automatic = recent.filter(isAutomaticSend);
  const rows = automatic.filter((r) => r.provider === PROVIDER);

  const outbound = new Map<string, AuditOutboundRow[]>();
  const inbound = new Map<string, AuditInboundRow[]>();
  const inboundKey = (contact: string | null, property: string | null, phone: string | null) =>
    JSON.stringify([contact, property, phone]);
  const phones = [...new Set(rows.flatMap((r) => (r.to_address ? [r.to_address] : [])))];
  for (const chunk of chunks(phones)) {
    for (const r of await loadOutbound(db, opts.orgId, catalog, chunk)) {
      outbound.set(r.to_address, [...(outbound.get(r.to_address) ?? []), r]);
    }
    const replies = await readAll<MessageRow>("inbound history", (after) => {
      let q = db.from("messages").select("id, from_address, to_address, created_at, contact_id, property_id")
        .eq("org_id", opts.orgId).eq("channel", "sms").eq("direction", "inbound")
        .in("from_address", chunk).order("id").limit(PAGE);
      if (after) q = q.gt("id", after);
      return q;
    });
    for (const r of replies) {
      const key = inboundKey(r.contact_id, r.property_id, r.from_address);
      inbound.set(key, [...(inbound.get(key) ?? []), r]);
    }
  }

  const counts: Record<AuditVerdict, number> = { consistent: 0, wrong: 0, reconcile: 0 };
  const findings: Record<AuditVerdict, string[]> = { consistent: [], wrong: [], reconcile: [] };
  for (const row of rows) {
    const { verdict, reason } = classifyAutomaticSend(row, {
      outbound: outbound.get(row.to_address ?? "") ?? [],
      inbound: inbound.get(inboundKey(row.contact_id, row.property_id, row.to_address)) ?? [],
      defaultSender: opts.defaultSender,
    });
    counts[verdict] += 1;
    findings[verdict].push(`${row.id}  ${row.created_at}  ${reason}`);
  }
  console.log(`automatic texts since ${opts.since}: ${rows.length}`);
  console.log(`consistent ${counts.consistent}, wrong ${counts.wrong}, reconcile ${counts.reconcile}`);
  if (automatic.length > rows.length) {
    console.log(`not judged (provider is not ${PROVIDER}): ${automatic.length - rows.length}`);
  }
  printList("WRONG", findings.wrong);
  printList("RECONCILE", findings.reconcile);

  const skipped = await readAll<StepRun>("skipped drip steps", (after) => {
    let q = db.from("sequence_step_runs")
      .select("id, enrollment_id, run_at, skipped_reason, failure_reason, attempt_outcome, message_id, sequence_enrollments!inner(org_id, pause_reason)")
      .eq("sequence_enrollments.org_id", opts.orgId)
      .not("skipped_reason", "is", null).gte("run_at", opts.since).order("id").limit(PAGE);
    if (after) q = q.gt("id", after);
    return q;
  });
  const runs = splitSkippedRuns(skipped.map((r) => ({ ...r, pause_reason: r.sequence_enrollments.pause_reason })));
  const runLine = (r: StepRun) =>
    `${r.id}  enrollment=${r.enrollment_id}  ${r.run_at}  ${r.skipped_reason}/${r.attempt_outcome}  message=${r.message_id ?? "none"}`;
  printList("Skipped drip steps whose drip is paused for an unavailable established number",
    runs.senderUnavailable.map((r) => `${runLine(r)}  pause=${r.pause_reason}  ${r.failure_reason ?? ""}`.trimEnd()));
  printList("Other skipped drip steps with a failure reason", runs.withFailureReason.map((r) => `${runLine(r)}  ${r.failure_reason}`));
  // The pause reason is the drip's current one: a drip resumed since then is only in this count.
  console.log(`  (skipped for neither reason, not listed: ${runs.rest.length})`);

  // updated_at moves on every later change, so this can list a text attempted before the time, never miss one after it.
  const precallTitle = "Norma pre-call texts refused or failed";
  const precalls = await readOrPrintSql<PrecallAuditRow>(
    "Norma pre-call",
    precallTitle,
    `select id, precall_sms_status, created_at, updated_at from public.norma_call_requests where org_id = '${opts.orgId}' and updated_at >= '${opts.since}' and precall_sms_status ~ '^(refused|failed)(:|$)' order by updated_at;`,
    (after) => {
      let q = db.from("norma_call_requests").select("id, precall_sms_status, created_at, updated_at")
        .eq("org_id", opts.orgId).gte("updated_at", opts.since)
        .not("precall_sms_status", "is", null).order("id").limit(PAGE);
      if (after) q = q.gt("id", after);
      return q;
    },
  );
  if (precalls) {
    printList(precallTitle, precalls.filter((r) => isUnsentPrecall(r.precall_sms_status)).map((r) =>
      `${r.id}  ${r.precall_sms_status}  created=${r.created_at}  updated=${r.updated_at}`));
  }

  const title = "Seller reminders skipped, failed, uncertain or waiting to retry";
  const columns = "id, status, skip_reason, attempts, send_at, due_at, updated_at, contact_id";
  const reminders = await readOrPrintSql<ReminderRow>(
    "seller reminders",
    title,
    `select ${columns} from public.seller_appointment_reminders where org_id = '${opts.orgId}' and updated_at >= '${opts.since}' and (status in ('skipped','failed','uncertain') or (status in ('pending','claimed') and attempts > 0)) order by updated_at;`,
    (after) => {
      let q = db.from("seller_appointment_reminders").select(columns)
        .eq("org_id", opts.orgId).gte("updated_at", opts.since)
        .or("status.in.(skipped,failed,uncertain),and(status.in.(pending,claimed),attempts.gt.0)")
        .order("id").limit(PAGE);
      if (after) q = q.gt("id", after);
      return q;
    },
  );
  if (reminders) {
    printList(title, reminders.map((r) =>
      `${r.id}  ${r.status}  ${r.skip_reason ?? "no reason"}  attempts=${r.attempts}  send_at=${r.send_at}  due_at=${r.due_at}`));
  }
  if (counts.wrong > 0) process.exitCode = 1;
}

/** Contacts holding any of the phones; wider than the one number a send would pick, on purpose. */
async function contactsWithPhones(db: SupabaseClient, orgId: string, contactIds: string[], phones: Set<string>): Promise<Set<string>> {
  const matches = new Set<string>();
  for (const chunk of chunks([...new Set(contactIds)])) {
    const { data, error } = await db.from("contacts").select("id, phone_1, phone_2, phone_3").eq("org_id", orgId).in("id", chunk);
    if (error) throw new Error(`contact read: ${error.message}`);
    for (const c of data ?? []) {
      if ([c.phone_1, c.phone_2, c.phone_3].some((p) => phones.has(normalizePhone(p) ?? ""))) matches.add(c.id);
    }
  }
  return matches;
}

async function preflip(db: SupabaseClient, opts: Options): Promise<void> {
  const catalog = await loadCatalog(db, opts.orgId);
  const report = buildPreflipReport(await loadOutbound(db, opts.orgId, catalog, null), catalog, opts.defaultSender);
  printList(`a. Seller phones whose established sender is not ${opts.defaultSender}`, report.differing.map((r) =>
    `${mask(r.phone)}  ${r.sender}  ${r.tier}  message=${r.evidenceId}`));
  printList("b. Queued/paused non-campaign texts stamped with another number", report.waiting.map((r) =>
    `${r.id}  ${r.status}  stamped=${r.stamped ?? "(none)"}  established=${r.sender}`));
  printList("c. Catalog status of every established sender", report.senders.map((r) =>
    `${r.sender}  ${r.status}  phones=${r.phones}${r.status === "active" ? "" : "  <-- STOP: these sellers would pause"}`));

  const horizon = new Date(Date.now() + DAY_MS).toISOString();
  const phones = new Set(report.differing.map((r) => normalizePhone(r.phone) ?? r.phone));
  const enrollments = await readAll<Enrollment>("due enrollments", (after) => {
    let q = db.from("sequence_enrollments").select("id, contact_id, next_run_at")
      .eq("org_id", opts.orgId).eq("status", "active").lte("next_run_at", horizon).order("id").limit(PAGE);
    if (after) q = q.gt("id", after);
    return q;
  });
  const columns = "id, status, send_at, due_at, contact_id";
  const title = "d. Pending reminders due in 24h";
  const reminders = await readOrPrintSql<ReminderRow>(
    "seller reminders",
    `${title} for the phones in a`,
    `select ${columns} from public.seller_appointment_reminders where org_id = '${opts.orgId}' and status in ('pending','claimed') and send_at <= '${horizon}' order by send_at; -- then keep the contacts holding a phone in list a`,
    (after) => {
      let q = db.from("seller_appointment_reminders").select(columns)
        .eq("org_id", opts.orgId).in("status", ["pending", "claimed"]).lte("send_at", horizon).order("id").limit(PAGE);
      if (after) q = q.gt("id", after);
      return q;
    },
  );
  const contactIds = [...enrollments, ...(reminders ?? [])].flatMap((r) => (r.contact_id ? [r.contact_id] : []));
  const affected = await contactsWithPhones(db, opts.orgId, contactIds, phones);
  printList("d. Active drips due in 24h for the phones in a", enrollments
    .filter((r) => r.contact_id && affected.has(r.contact_id))
    .map((r) => `${r.id}  contact=${r.contact_id}  next_run_at=${r.next_run_at}`));
  if (reminders) {
    // A reminder without a stored contact resolves one at send time, so it cannot be ruled out here.
    printList(`${title} for the phones in a`, reminders
      .filter((r) => !r.contact_id || affected.has(r.contact_id))
      .map((r) => `${r.id}  contact=${r.contact_id ?? "unknown, check by hand"}  ${r.status}  send_at=${r.send_at}`));
  }
}

async function main(): Promise<void> {
  const opts = parseOptions(process.argv.slice(2));
  // Untyped: the generated types do not include seller_appointment_reminders.
  const db = createAdminClient() as unknown as SupabaseClient;
  console.log(`established-sender audit (read-only): mode=${opts.preflip ? "preflip" : "audit"} org=${opts.orgId} target=${adminClientTargetUrl()}`);
  await (opts.preflip ? preflip(db, opts) : audit(db, opts));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
