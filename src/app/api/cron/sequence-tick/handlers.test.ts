import { beforeEach, describe, expect, it, vi } from "vitest";

const { processEnrollmentTick, releaseQueuedMessage, failQueuedMessage, reportError } =
  vi.hoisted(() => ({
    processEnrollmentTick: vi.fn(),
    releaseQueuedMessage: vi.fn(),
    failQueuedMessage: vi.fn(),
    reportError: vi.fn(),
  }));

vi.mock("@/lib/sequences/tick", () => ({ processEnrollmentTick }));
vi.mock("@/lib/messaging/send", () => ({
  failQueuedMessage,
  PROVIDER_PENDING_STALE_MS: 60_000,
  releaseQueuedMessage,
}));
vi.mock("@/lib/errors/report", () => ({ reportError }));

import { runSequenceTick } from "./handlers";

function resultBuilder(
  data: unknown,
  error: unknown = null,
  onCall?: (method: string, args: unknown[]) => void,
) {
  const builder: Record<string, unknown> = {};
  for (const method of ["select", "eq", "neq", "in", "is", "not", "lt", "lte", "or", "order", "limit", "update"]) {
    builder[method] = (...args: unknown[]) => {
      onCall?.(method, args);
      return builder;
    };
  }
  builder.then = (resolve: (value: unknown) => unknown) =>
    resolve({ data, error });
  builder.maybeSingle = () => Promise.resolve({ data, error });
  return builder;
}

function makeClient(due: unknown[]) {
  return {
    from: vi.fn((table: string) => {
      if (table === "sequence_enrollments") return resultBuilder(due);
      return resultBuilder([]);
    }),
  } as never;
}

function makePagedClient(
  pages: unknown[][],
  onEnrollmentQuery: (pageIndex: number, method: string, args: unknown[]) => void,
) {
  let enrollmentQuery = 0;
  return {
    from: vi.fn((table: string) => {
      if (table === "sequence_enrollments") {
        const pageIndex = enrollmentQuery++;
        return resultBuilder(
          pages[Math.min(pageIndex, pages.length - 1)] ?? [],
          null,
          (method, args) => onEnrollmentQuery(pageIndex, method, args),
        );
      }
      return resultBuilder([]);
    }),
  } as never;
}

describe("runSequenceTick enrollment isolation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    releaseQueuedMessage.mockReset();
    failQueuedMessage.mockReset();
    releaseQueuedMessage.mockResolvedValue({ status: "sent" });
  });

  it("counts a thrown enrollment as failed and continues to the next due row", async () => {
    const due = [
      { id: "enrollment-1" },
      { id: "enrollment-2" },
    ];
    processEnrollmentTick
      .mockRejectedValueOnce(new Error("template rendering failed"))
      .mockResolvedValueOnce({
        status: "sent",
        enrollmentId: "enrollment-2",
        stepIndex: 0,
        messageId: "message-2",
      });

    const summary = await runSequenceTick(makeClient(due), { budgetMs: 10_000 });

    expect(summary.processed).toBe(2);
    expect(summary.outcomes).toEqual({ failed: 1, sent: 1 });
    expect(processEnrollmentTick).toHaveBeenNthCalledWith(1, expect.anything(), due[0]);
    expect(processEnrollmentTick).toHaveBeenNthCalledWith(2, expect.anything(), due[1]);
    expect(reportError).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        extra: { enrollmentId: "enrollment-1" },
      }),
    );
  });

  it("looks past a full retained-claim page with stable keyset ordering", async () => {
    const dueAt = "2026-09-17T12:00:00.000Z";
    const retained = Array.from({ length: 100 }, (_, index) => ({
      id: `retained-${String(index).padStart(3, "0")}`,
      next_run_at: dueAt,
    }));
    const independent = { id: "independent", next_run_at: dueAt };
    const enrollmentQueries: Array<{ page: number; method: string; args: unknown[] }> = [];
    processEnrollmentTick.mockImplementation(async (_client, enrollment) =>
      enrollment.id === independent.id
        ? { status: "sent", enrollmentId: enrollment.id, stepIndex: 0, messageId: "message-101" }
        : { status: "skipped_already_claimed", enrollmentId: enrollment.id },
    );

    const summary = await runSequenceTick(
      makePagedClient([retained, [independent]], (page, method, args) => {
        enrollmentQueries.push({ page, method, args });
      }),
      { budgetMs: 10_000 },
    );

    expect(summary.processed).toBe(101);
    expect(summary.outcomes).toEqual({ skipped_already_claimed: 100, sent: 1 });
    expect(enrollmentQueries.filter(({ method }) => method === "order")).toHaveLength(4);
    expect(enrollmentQueries.filter(({ method }) => method === "or")).toEqual([
      expect.objectContaining({
        page: 1,
        args: [expect.stringContaining("next_run_at.gt.2026-09-17T12:00:00.000Z")],
      }),
    ]);
  });

  it("keeps ordinary due work within one batch when the page has actionable work", async () => {
    const due = Array.from({ length: 100 }, (_, index) => ({
      id: `due-${index}`,
      next_run_at: "2026-09-17T12:00:00.000Z",
    }));
    const enrollmentQueries: number[] = [];
    processEnrollmentTick.mockImplementation(async (_client, enrollment) =>
      enrollment.id === due[0].id
        ? { status: "sent", enrollmentId: enrollment.id, stepIndex: 0, messageId: "message-1" }
        : { status: "skipped_already_claimed", enrollmentId: enrollment.id },
    );

    const summary = await runSequenceTick(
      makePagedClient([due], (page, method) => {
        if (method === "select") enrollmentQueries.push(page);
      }),
      { budgetMs: 10_000 },
    );

    expect(summary.processed).toBe(100);
    expect(enrollmentQueries).toEqual([0]);
    expect(summary.outcomes).toEqual({ sent: 1, skipped_already_claimed: 99 });
  });

  it("skips enrollments whose lead has an open Norma call request, and carries on with the rest", async () => {
    const dueAt = "2026-09-17T12:00:00.000Z";
    const due = [
      { id: "held", property_id: "property-held", next_run_at: dueAt },
      { id: "free", property_id: "property-free", next_run_at: dueAt },
    ];
    processEnrollmentTick.mockResolvedValue({ status: "sent", enrollmentId: "free", stepIndex: 0, messageId: "m" });
    const client = {
      from: vi.fn((table: string) => {
        if (table === "sequence_enrollments") return resultBuilder(due);
        if (table === "norma_call_requests") return resultBuilder([{ property_id: "property-held" }]);
        return resultBuilder([]);
      }),
    } as never;

    const summary = await runSequenceTick(client, { budgetMs: 10_000 });

    expect(processEnrollmentTick).toHaveBeenCalledTimes(1);
    expect(processEnrollmentTick).toHaveBeenCalledWith(expect.anything(), due[1]);
    expect(summary.processed).toBe(1);
  });

  it.each(["PGRST205", "42P01"])("treats a missing Norma table (%s) as no holds, silently", async (code) => {
    const due = [{ id: "free", property_id: "property-free", next_run_at: "2026-09-17T12:00:00.000Z" }];
    processEnrollmentTick.mockResolvedValue({ status: "sent", enrollmentId: "free", stepIndex: 0, messageId: "m" });
    reportError.mockClear();
    const client = {
      from: vi.fn((table: string) => {
        if (table === "sequence_enrollments") return resultBuilder(due);
        if (table === "norma_call_requests") return resultBuilder(null, { code, message: "missing" });
        return resultBuilder([]);
      }),
    } as never;
    const summary = await runSequenceTick(client, { budgetMs: 10_000 });
    expect(summary.processed).toBe(1);
    expect(reportError).not.toHaveBeenCalled();
  });

  it("does not stop the tick when the Norma hold lookup fails (the pause is the primary control)", async () => {
    const due = [{ id: "free", property_id: "property-free", next_run_at: "2026-09-17T12:00:00.000Z" }];
    processEnrollmentTick.mockResolvedValue({ status: "sent", enrollmentId: "free", stepIndex: 0, messageId: "m" });
    const client = {
      from: vi.fn((table: string) => {
        if (table === "sequence_enrollments") return resultBuilder(due);
        if (table === "norma_call_requests") return resultBuilder(null, { message: "relation does not exist" });
        return resultBuilder([]);
      }),
    } as never;

    const summary = await runSequenceTick(client, { budgetMs: 10_000 });

    expect(summary.processed).toBe(1);
    expect(reportError).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({ tags: { surface: "cron_sequence_tick_norma_hold" } }),
    );
  });
});

describe("runSequenceTick routing v2 flag-off rollback", () => {
  beforeEach(() => vi.clearAllMocks());

  it("calls routing_v2_reconcile_claims then routing_v2_stop_disabled before reading due enrollments, every tick", async () => {
    const order: string[] = [];
    const client = {
      rpc: vi.fn(async (fn: string) => { order.push(`rpc:${fn}`); return { data: {}, error: null }; }),
      from: vi.fn((table: string) => { order.push(`from:${table}`); return resultBuilder([]); }),
    } as never;
    await runSequenceTick(client);
    expect(order.slice(0, 2)).toEqual(["rpc:routing_v2_reconcile_claims", "rpc:routing_v2_stop_disabled"]);
    expect(order).toContain("from:sequence_enrollments");
  });

  it("a stop_disabled failure is reported and never blocks the legacy tick", async () => {
    const client = {
      rpc: vi.fn(async () => ({ data: null, error: { code: "XX000", message: "boom" } })),
      from: vi.fn(() => resultBuilder([])),
    } as never;
    await expect(runSequenceTick(client)).resolves.toBeTruthy();
    expect(reportError).toHaveBeenCalled();
  });
});

describe("runSequenceTick quiet-hours deferral", () => {
  it("moves a blocked non-campaign row 30 minutes out: no failure, status or retry metadata change", async () => {
    vi.clearAllMocks();
    releaseQueuedMessage.mockReset();
    releaseQueuedMessage.mockResolvedValue({ status: "blocked_quiet_hours", reason: "quiet hours" });
    const updates: unknown[] = [];
    const messageFilters: unknown[][] = [];
    const client = {
      from: vi.fn((table: string) =>
        table === "messages"
          ? resultBuilder([{ id: "reply-row", metadata: null }], null, (method, args) => {
              if (method === "update") updates.push(args[0]);
              if (method === "is") messageFilters.push(args);
            })
          : resultBuilder([]),
      ),
    } as never;

    const before = Date.now();
    const summary = await runSequenceTick(client, { budgetMs: 10_000 });

    expect(summary.drainOutcomes).toEqual({ blocked_quiet_hours: 1 });
    expect(failQueuedMessage).not.toHaveBeenCalled();
    // The shared batch holds non-campaign rows only.
    expect(messageFilters).toEqual([["campaign_id", null]]);
    const [deferred] = updates;
    expect(Object.keys(deferred as object)).toEqual(["scheduled_for"]);
    const deferredMs = Date.parse((deferred as { scheduled_for: string }).scheduled_for) - before;
    expect(deferredMs).toBeGreaterThanOrEqual(30 * 60_000);
    expect(deferredMs).toBeLessThan(31 * 60_000);
  });
});
