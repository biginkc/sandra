import type { SupabaseClient } from "@supabase/supabase-js";

import { normalizePhone } from "@/lib/csv/normalize";
import { envFlag } from "@/lib/norma/config";
import type { Database } from "@/lib/supabase/types";

import { loadSenderCatalog, type SenderCatalogRow } from "./delivery";

/**
 * Established sender: the business number Sandra last used with a seller phone,
 * so a text with no campaign and no reply to answer keeps coming from the number
 * the seller already knows instead of the provider default.
 */

/** Fixed prefix: rollback recovery finds the drip pauses this caused by it. */
export const ESTABLISHED_SENDER_LOOKUP_ERROR_PREFIX = "established sender lookup failed:";

/** A full page may hide older history, so it is a lookup failure, never a guess. */
const HISTORY_LIMIT = 500;

/** SMS_ESTABLISHED_SENDER_ENABLED: off unless a human turns it on. Read on every call. */
export function isEstablishedSenderEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return envFlag(env.SMS_ESTABLISHED_SENDER_ENABLED);
}

export type EstablishedSender = {
  number: string;
  /** The `messages` row that decided it. */
  evidenceId: string;
  /** E1: last actually sent. E2: last attempted, used only when nothing was ever sent. */
  tier: "E1" | "E2";
  catalogStatus: string;
};

export type EstablishedSenderResult =
  | { ok: true; sender: null }
  | { ok: true; sender: EstablishedSender }
  | { ok: false; error: string };

export type EstablishedSenderHistoryRow = {
  id: string;
  from_address: string | null;
  status: string;
  sent_at: string | null;
  created_at: string;
  /** `metadata.repSms`; present only on a rep's own texts. */
  repSms: unknown;
};

/** Microseconds since the epoch; Date.parse alone drops Postgres' last three digits. */
function micros(timestamp: string): number {
  const fraction = /\.(\d+)/.exec(timestamp)?.[1] ?? "";
  return Date.parse(timestamp) * 1000 + Number(fraction.padEnd(6, "0").slice(3, 6));
}

/** Pure E1/E2 ranking. Rep texts and numbers absent from the catalog are not evidence. */
export function rankEstablishedSender(
  rows: readonly EstablishedSenderHistoryRow[],
  catalog: readonly SenderCatalogRow[],
): EstablishedSender | null {
  const statusByNumber = new Map(catalog.map((entry) => [entry.phone_e164, entry.status]));
  const candidates = rows.flatMap((row) => {
    if (!row.from_address || row.repSms != null) return [];
    const number = normalizePhone(row.from_address) ?? row.from_address;
    const catalogStatus = statusByNumber.get(number);
    if (catalogStatus === undefined) return [];
    const createdAt = micros(row.created_at);
    return [{
      id: row.id,
      number,
      catalogStatus,
      wasSent: row.status === "sent" || row.status === "delivered",
      createdAt,
      sentAt: row.sent_at ? micros(row.sent_at) : createdAt,
    }];
  });

  const sent = candidates.filter((candidate) => candidate.wasSent);
  const tier = sent.length > 0 ? "E1" : "E2";
  const [best] = (tier === "E1" ? sent : candidates).sort(
    (a, b) =>
      (tier === "E1" ? b.sentAt - a.sentAt : 0) ||
      b.createdAt - a.createdAt ||
      (a.id < b.id ? 1 : -1),
  );
  return best
    ? { number: best.number, evidenceId: best.id, tier, catalogStatus: best.catalogStatus }
    : null;
}

/**
 * Reads the phone's whole outbound history in ONE statement and ranks it in
 * memory: with two reads, a row moving queued -> sent between them could make the
 * history disappear. Every failure is returned; callers must not use the default.
 */
export async function loadEstablishedSender(
  supabase: SupabaseClient<Database>,
  args: {
    orgId: string;
    providerId: string;
    toAddress: string;
    /** Already-loaded catalog rows for this org + provider, to avoid a second read. */
    catalog?: readonly SenderCatalogRow[];
  },
): Promise<EstablishedSenderResult> {
  const fail = (detail: string): EstablishedSenderResult => ({
    ok: false,
    error: `${ESTABLISHED_SENDER_LOOKUP_ERROR_PREFIX} ${detail}`,
  });
  try {
    const [history, catalog] = await Promise.all([
      supabase
        .from("messages")
        .select("id, from_address, status, sent_at, created_at, repSms:metadata->repSms")
        .eq("org_id", args.orgId)
        .eq("channel", "sms")
        .eq("direction", "outbound")
        .eq("provider", args.providerId)
        .eq("to_address", normalizePhone(args.toAddress) ?? args.toAddress)
        .not("from_address", "is", null)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(HISTORY_LIMIT),
      args.catalog ?? loadSenderCatalog(supabase, args.orgId, args.providerId),
    ]);
    if (history.error) return fail(history.error.message);
    const rows = history.data ?? [];
    if (rows.length >= HISTORY_LIMIT) {
      return fail(`${HISTORY_LIMIT} or more outbound rows for this phone`);
    }
    return { ok: true, sender: rankEstablishedSender(rows, catalog) };
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error));
  }
}
