import { describe, expect, it, vi } from "vitest";

import {
  ESTABLISHED_SENDER_LOOKUP_ERROR_PREFIX,
  isEstablishedSenderEnabled,
  loadEstablishedSender,
  rankEstablishedSender,
  type EstablishedSenderHistoryRow,
} from "./established-sender";

const KC = "+18165550145";
const LOCAL = "+13175550101";
const OTHER = "+16145550199";
const SELLER = "+13175550177";
const CATALOG = [
  { phone_e164: KC, status: "active" },
  { phone_e164: LOCAL, status: "active" },
];

function row(over: Partial<EstablishedSenderHistoryRow> & { id: string }): EstablishedSenderHistoryRow {
  return {
    from_address: LOCAL,
    status: "sent",
    sent_at: null,
    created_at: "2026-12-01T15:00:00+00:00",
    repSms: null,
    ...over,
  };
}

describe("isEstablishedSenderEnabled", () => {
  it("is off by default and accepts envFlag's truthy values", () => {
    for (const value of [undefined, "", "false", "0", "off"]) {
      expect(isEstablishedSenderEnabled({ SMS_ESTABLISHED_SENDER_ENABLED: value } as unknown as NodeJS.ProcessEnv)).toBe(false);
    }
    for (const value of ["1", "true", " TRUE ", "yes", "on"]) {
      expect(isEstablishedSenderEnabled({ SMS_ESTABLISHED_SENDER_ENABLED: value } as unknown as NodeJS.ProcessEnv)).toBe(true);
    }
  });

  it("reads process.env on every call", () => {
    vi.stubEnv("SMS_ESTABLISHED_SENDER_ENABLED", "true");
    expect(isEstablishedSenderEnabled()).toBe(true);
    vi.stubEnv("SMS_ESTABLISHED_SENDER_ENABLED", "");
    expect(isEstablishedSenderEnabled()).toBe(false);
    vi.unstubAllEnvs();
  });
});

describe("rankEstablishedSender", () => {
  it("no candidates -> null (no rows, rep rows only, non-catalog only)", () => {
    expect(rankEstablishedSender([], CATALOG)).toBeNull();
    expect(rankEstablishedSender([row({ id: "a", repSms: { actorUserId: "u" } })], CATALOG)).toBeNull();
    expect(rankEstablishedSender([row({ id: "a", from_address: OTHER })], CATALOG)).toBeNull();
    expect(rankEstablishedSender([row({ id: "a", from_address: null })], CATALOG)).toBeNull();
  });

  it("E1 orders by sent_at, not created_at", () => {
    const rows = [
      row({ id: "tue", created_at: "2026-12-01T15:00:00+00:00", sent_at: "2026-12-01T15:00:05+00:00" }),
      row({ id: "mon", from_address: KC, created_at: "2026-11-30T15:00:00+00:00", sent_at: "2026-12-02T15:00:00+00:00" }),
    ];
    expect(rankEstablishedSender(rows, CATALOG)).toEqual({ number: KC, evidenceId: "mon", tier: "E1", catalogStatus: "active" });
  });

  it("a legacy null sent_at ranks by created_at", () => {
    const legacy = row({ id: "legacy", created_at: "2026-12-03T15:00:00+00:00" });
    const older = row({ id: "older", from_address: KC, status: "delivered", created_at: "2026-12-01T15:00:00+00:00", sent_at: "2026-12-02T15:00:00+00:00" });
    expect(rankEstablishedSender([older, legacy], CATALOG)?.evidenceId).toBe("legacy");
  });

  it("E1 ties: created_at desc, then id desc", () => {
    const sent_at = "2026-12-02T15:00:00+00:00";
    const a = row({ id: "a", sent_at, created_at: "2026-12-01T15:00:00+00:00" });
    const b = row({ id: "b", sent_at, created_at: "2026-12-01T14:00:00+00:00", from_address: KC });
    const c = row({ id: "c", sent_at, created_at: "2026-12-01T15:00:00+00:00", from_address: KC });
    expect(rankEstablishedSender([a, b], CATALOG)?.evidenceId).toBe("a");
    expect(rankEstablishedSender([a, b, c], CATALOG)?.evidenceId).toBe("c");
    expect(rankEstablishedSender([c, b, a], CATALOG)?.evidenceId).toBe("c");
  });

  it("keeps Postgres microseconds and compares differently formatted timestamps as instants", () => {
    const early = row({ id: "z", sent_at: "2026-12-02T15:00:00.123456+00:00", from_address: KC });
    const late = row({ id: "a", sent_at: "2026-12-02T15:00:00.123457+00:00" });
    expect(rankEstablishedSender([early, late], CATALOG)?.evidenceId).toBe("a");
    const zulu = row({ id: "b", sent_at: "2026-12-02T15:00:01Z", from_address: KC });
    expect(rankEstablishedSender([late, zulu], CATALOG)?.evidenceId).toBe("b");
  });

  it("E2 only when E1 is empty: greatest created_at, ties id desc", () => {
    const failed = row({ id: "b", status: "failed" });
    const queued = row({ id: "c", status: "queued", from_address: KC });
    expect(rankEstablishedSender([failed, queued], CATALOG)).toMatchObject({ evidenceId: "c", tier: "E2" });
    const delivered = row({ id: "a", status: "delivered", created_at: "2026-10-01T15:00:00+00:00" });
    expect(rankEstablishedSender([failed, queued, delivered], CATALOG)).toMatchObject({ evidenceId: "a", tier: "E1" });
  });

  it("an inactive catalog number is still a candidate and carries its status", () => {
    expect(rankEstablishedSender([row({ id: "a" })], [{ phone_e164: LOCAL, status: "inactive" }]))
      .toEqual({ number: LOCAL, evidenceId: "a", tier: "E1", catalogStatus: "inactive" });
  });
});

type Result = { data: unknown; error: { message: string } | null };
function client(results: Record<string, Result | Error>) {
  const calls: Array<{ table: string; method: string; args: unknown[] }> = [];
  const from = vi.fn((table: string) => {
    const builder: Record<string, unknown> = {};
    for (const method of ["select", "eq", "not", "order", "limit"]) {
      builder[method] = (...args: unknown[]) => {
        calls.push({ table, method, args });
        return builder;
      };
    }
    builder.then = (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) => {
      const result = results[table]!;
      return (result instanceof Error ? Promise.reject(result) : Promise.resolve(result)).then(resolve, reject);
    };
    return builder;
  });
  return { supabase: { from } as never, from, calls };
}
const ARGS = { orgId: "org-1", providerId: "mock", toAddress: SELLER };
const catalogOk = { data: CATALOG, error: null };

describe("loadEstablishedSender", () => {
  it("issues one bounded messages statement plus the catalog read", async () => {
    const { supabase, from, calls } = client({
      messages: { data: [row({ id: "a" })], error: null },
      provider_sender_numbers: catalogOk,
    });
    expect(await loadEstablishedSender(supabase, ARGS)).toEqual({
      ok: true,
      sender: { number: LOCAL, evidenceId: "a", tier: "E1", catalogStatus: "active" },
    });
    expect(from.mock.calls.map(([table]) => table).sort()).toEqual(["messages", "provider_sender_numbers"]);
    const messages = calls.filter((c) => c.table === "messages");
    expect(messages.filter((c) => c.method === "eq").map((c) => c.args)).toEqual([
      ["org_id", "org-1"], ["channel", "sms"], ["direction", "outbound"], ["provider", "mock"], ["to_address", SELLER],
    ]);
    expect(messages.filter((c) => c.method === "not").map((c) => c.args)).toEqual([["from_address", "is", null]]);
    expect(messages.filter((c) => c.method === "order").map((c) => c.args)).toEqual([
      ["created_at", { ascending: false }], ["id", { ascending: false }],
    ]);
    expect(messages.filter((c) => c.method === "limit").map((c) => c.args)).toEqual([[500]]);
  });

  it("does not read the catalog again when the caller supplies it", async () => {
    const { supabase, from } = client({ messages: { data: [], error: null } });
    expect(await loadEstablishedSender(supabase, { ...ARGS, catalog: CATALOG })).toEqual({ ok: true, sender: null });
    expect(from).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["messages error", { messages: { data: null, error: { message: "boom" } }, provider_sender_numbers: catalogOk }],
    ["messages throw", { messages: new Error("boom"), provider_sender_numbers: catalogOk }],
    ["catalog error", { messages: { data: [], error: null }, provider_sender_numbers: { data: null, error: { message: "boom" } } }],
    ["500 rows", {
      messages: { data: Array.from({ length: 500 }, (_, i) => row({ id: String(i) })), error: null },
      provider_sender_numbers: catalogOk,
    }],
  ] as Array<[string, Record<string, Result | Error>]>)("fails closed with the fixed prefix: %s", async (_label, results) => {
    const result = await loadEstablishedSender(client(results).supabase, ARGS);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.startsWith(ESTABLISHED_SENDER_LOOKUP_ERROR_PREFIX)).toBe(true);
  });

  it("499 rows still resolves", async () => {
    const data = Array.from({ length: 499 }, (_, i) => row({ id: String(i) }));
    expect(await loadEstablishedSender(client({ messages: { data, error: null }, provider_sender_numbers: catalogOk }).supabase, ARGS))
      .toMatchObject({ ok: true, sender: { number: LOCAL } });
  });
});
