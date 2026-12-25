import { describe, expect, it } from "vitest";

import {
  buildPreflipReport,
  classifyAutomaticSend,
  isAutomaticSend,
  isUnsentPrecall,
  rankEstablishedSender,
  splitSkippedRuns,
  type AuditContext,
  type AuditedRow,
  type AuditInboundRow,
  type AuditOutboundRow,
} from "./established-sender-audit";

const DEFAULT = "+18165550100";
const LOCAL = "+13175550101";
const OTHER = "+19125550102";
const SELLER = "+13175550199";

const at = (day: number, time = "12:00:00") => `2026-12-${String(day).padStart(2, "0")}T${time}+00:00`;

function out(id: string, over: Partial<AuditOutboundRow> = {}): AuditOutboundRow {
  return {
    id, from_address: LOCAL, status: "delivered", sent_at: at(1), created_at: at(1),
    isRep: false, inCatalog: true, ...over,
  };
}
function row(over: Partial<AuditedRow> = {}, metadata: Record<string, unknown> = {}): AuditedRow {
  return {
    id: "send", from_address: LOCAL, to_address: SELLER, created_at: at(10), campaign_id: null,
    metadata: { generated_by: "sequence_tick", ...metadata }, ...over,
  };
}
const ctx = (outbound: AuditOutboundRow[] = [], inbound: AuditInboundRow[] = []): AuditContext =>
  ({ outbound, inbound, defaultSender: DEFAULT });
const established = (evidence: string, tier = "E1") =>
  ({ senderSource: "established", senderEvidenceId: evidence, senderEvidenceTier: tier });
const verdict = (r: AuditedRow, c: AuditContext) => classifyAutomaticSend(r, c).verdict;

describe("splitSkippedRuns", () => {
  it("lists a sender-unavailable run although it has no failure reason, and each run once", () => {
    const unavailable = { id: "a", failure_reason: null, pause_reason: "established_sender_unavailable" };
    const both = { id: "b", failure_reason: "boom", pause_reason: "established_sender_unavailable" };
    const failed = { id: "c", failure_reason: "boom", pause_reason: null };
    const other = { id: "d", failure_reason: null, pause_reason: "inbound_reply" };
    expect(splitSkippedRuns([unavailable, both, failed, other])).toEqual({
      senderUnavailable: [unavailable, both], withFailureReason: [failed], rest: [other],
    });
  });
});

describe("isUnsentPrecall", () => {
  it.each([
    ["refused:blocked_no_approved_sender", true],
    ["failed:db_error", true],
    ["failed", true],
    ["sent:sent", false],
    ["queued:queued", false],
    ["skipped:no_contact", false],
    [null, false],
  ])("%s -> %s", (status, expected) => expect(isUnsentPrecall(status)).toBe(expected));
});

describe("isAutomaticSend", () => {
  it.each([
    { generated_by: "sequence_tick" },
    { generated_by: "norma_precall" },
    { kind: "seller_appointment_reminder" },
    { senderMode: "auto" },
  ])("includes %o", (metadata) => {
    expect(isAutomaticSend(row({ metadata }))).toBe(true);
  });

  it("excludes campaign rows even when they look automatic", () => {
    expect(isAutomaticSend(row({ campaign_id: "campaign" }))).toBe(false);
  });

  it.each([null, "text", [], {}, { generated_by: "ai_responder_v1" }, { senderMode: "explicit" }])(
    "excludes non-automatic metadata %o", (metadata) => {
      expect(isAutomaticSend(row({ metadata }))).toBe(false);
    });
});

describe("rankEstablishedSender", () => {
  it("ranks sent rows by sent_at, not created_at", () => {
    expect(rankEstablishedSender([
      out("mon-wed", { from_address: DEFAULT, created_at: at(1), sent_at: at(3) }),
      out("tue", { created_at: at(2), sent_at: at(2) }),
    ])).toMatchObject({ tier: "E1", row: { id: "mon-wed" } });
  });

  it("ranks a legacy null sent_at by created_at", () => {
    expect(rankEstablishedSender([
      out("legacy", { created_at: at(5), sent_at: null }), out("older", { created_at: at(1), sent_at: at(4) }),
    ])?.row.id).toBe("legacy");
  });

  it("breaks ties by created_at, then id, at microsecond precision", () => {
    const sent_at = at(3);
    expect(rankEstablishedSender([
      out("z", { sent_at, created_at: at(1, "12:00:00.1234") }),
      out("a", { sent_at, created_at: at(1, "12:00:00.123401") }),
    ])?.row.id).toBe("a");
    expect(rankEstablishedSender([out("a"), out("b")])?.row.id).toBe("b");
  });

  it("prefers any sent row to a newer attempt, else uses the newest attempt", () => {
    const failed = out("failed", { status: "failed", created_at: at(5), sent_at: null });
    expect(rankEstablishedSender([failed, out("sent")])).toMatchObject({ tier: "E1", row: { id: "sent" } });
    expect(rankEstablishedSender([failed, out("queued", { status: "queued", sent_at: null })]))
      .toMatchObject({ tier: "E2", row: { id: "failed" } });
  });

  it("ignores rep, non-catalog and sender-less rows", () => {
    expect(rankEstablishedSender([
      out("rep", { isRep: true }), out("foreign", { inCatalog: false }), out("none", { from_address: null }),
    ])).toBeNull();
  });
});

describe("classifyAutomaticSend", () => {
  it("wrong: an untagged automatic send from the default to a seller with local history", () => {
    expect(verdict(row({ from_address: DEFAULT }), ctx([out("h")]))).toBe("wrong");
  });

  it("wrong: an untagged automatic send even when the number looks right", () => {
    expect(verdict(row(), ctx([out("h")]))).toBe("wrong");
  });

  it("wrong: established from a number other than its evidence row", () => {
    expect(verdict(row({ from_address: DEFAULT }, established("h")), ctx([out("h")]))).toBe("wrong");
  });

  it("wrong: established with a missing evidence id or row", () => {
    expect(verdict(row({}, established("gone")), ctx([out("h")]))).toBe("wrong");
    expect(verdict(row({}, { senderSource: "established" }), ctx([out("h")]))).toBe("wrong");
  });

  it("consistent: a valid E2 send", () => {
    expect(verdict(row({}, established("h", "E2")), ctx([out("h", { status: "failed", sent_at: null })])))
      .toBe("consistent");
  });

  it("consistent: the seller was texted from another number between enqueue and release", () => {
    expect(verdict(row({}, established("h")), ctx([
      out("h"), out("between", { from_address: OTHER, created_at: at(11), sent_at: at(11) }),
    ]))).toBe("consistent");
  });

  it("consistent: the seller's number legitimately changed after the flip", () => {
    const history = [out("old"), out("new", { from_address: OTHER, created_at: at(9), sent_at: at(9) })];
    expect(verdict(row({ created_at: at(8) }, established("old")), ctx(history))).toBe("consistent");
    expect(verdict(row({ from_address: OTHER }, established("new")), ctx(history))).toBe("consistent");
  });

  it("never wrong: a send landed between resolution and insert", () => {
    const landed = out("landed", { from_address: OTHER, created_at: at(10, "11:59:59.9"), sent_at: at(10, "11:59:59.9") });
    expect(verdict(row({}, established("h")), ctx([out("h"), landed]))).toBe("consistent");
    expect(verdict(row({ from_address: DEFAULT }, { senderSource: "default" }), ctx([landed]))).toBe("reconcile");
  });

  it("consistent: the evidence row's status and sent_at changed afterwards", () => {
    expect(verdict(row({}, established("h")), ctx([
      out("h", { status: "failed", sent_at: at(12) }), out("other", { from_address: OTHER }),
    ]))).toBe("consistent");
  });

  it("never wrong: legacy history with a null sent_at", () => {
    const legacy = out("legacy", { sent_at: null });
    expect(verdict(row({}, established("legacy")), ctx([legacy]))).toBe("consistent");
    const result = classifyAutomaticSend(row({ from_address: DEFAULT }, { senderSource: "default" }), ctx([legacy]));
    expect(result.verdict).toBe("reconcile");
    expect(result.reason).toContain("legacy");
  });

  it("default: consistent only without earlier candidate history", () => {
    const send = row({ from_address: DEFAULT }, { senderSource: "default" });
    expect(verdict(send, ctx())).toBe("consistent");
    expect(verdict(send, ctx([
      out("rep", { isRep: true }), out("foreign", { inCatalog: false }), out("later", { created_at: at(11) }),
      out("send", { from_address: DEFAULT, created_at: at(10) }),
    ]))).toBe("consistent");
    expect(verdict(row({}, { senderSource: "default" }), ctx())).toBe("reconcile");
  });

  it("sticky: consistent only with an earlier inbound to that number", () => {
    const send = row({}, { senderSource: "sticky" });
    expect(verdict(send, ctx([], [{ to_address: "13175550101", created_at: at(9) }]))).toBe("consistent");
    expect(verdict(send, ctx([], [{ to_address: LOCAL, created_at: at(11) }]))).toBe("reconcile");
    expect(verdict(send, ctx([], [{ to_address: OTHER, created_at: at(9) }]))).toBe("reconcile");
  });

  it.each(["explicit", "campaign", "something_new"])("reconcile: %s stamp on an automatic row", (senderSource) => {
    expect(verdict(row({}, { senderSource }), ctx([out("h")]))).toBe("reconcile");
  });

  it("refuses rows outside the population", () => {
    expect(() => classifyAutomaticSend(row({ campaign_id: "campaign" }), ctx())).toThrow(/population/);
  });
});

describe("buildPreflipReport", () => {
  const pre = (id: string, to_address: string, over: Partial<AuditOutboundRow> & { campaign_id?: string | null } = {}) =>
    ({ campaign_id: null, ...out(id, over), to_address });

  it("lists differing phones, mis-stamped waiting rows and every sender's catalog status", () => {
    const report = buildPreflipReport([
      pre("a1", SELLER),
      pre("a2", SELLER, { status: "queued", from_address: DEFAULT, sent_at: null, created_at: at(2) }),
      pre("a3", SELLER, { status: "paused", sent_at: null, created_at: at(2) }),
      pre("a4", SELLER, { status: "queued", from_address: DEFAULT, sent_at: null, campaign_id: "campaign" }),
      pre("b1", "+18165550198", { from_address: DEFAULT }),
      pre("c1", "+18165550197", { isRep: true }),
    ], new Map([[LOCAL, "inactive"], [DEFAULT, "active"]]), DEFAULT);

    expect(report.differing).toEqual([{ phone: SELLER, sender: LOCAL, tier: "E1", evidenceId: "a1" }]);
    expect(report.waiting).toEqual([{ id: "a2", status: "queued", stamped: DEFAULT, sender: LOCAL }]);
    expect(report.senders).toEqual([
      { sender: LOCAL, status: "inactive", phones: 1 },
      { sender: DEFAULT, status: "active", phones: 1 },
    ]);
  });
});
