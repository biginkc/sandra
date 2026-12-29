import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const send = vi.hoisted(() => ({ releaseQueuedMessage: vi.fn(), failQueuedMessage: vi.fn() }));
vi.mock("@/lib/messaging/send", () => ({ ...send, PROVIDER_PENDING_STALE_MS: 900_000 }));
vi.mock("@/lib/sequences/tick", () => ({ processEnrollmentTick: vi.fn() }));
vi.mock("@/lib/errors/report", () => ({ reportError: vi.fn() }));

import { campaignPaceRetryAt } from "@/lib/messaging/campaign-pace";
import { checkCampaignSendWindow } from "@/lib/messaging/campaign-send-window";

import { runSequenceTick } from "./handlers";

type Message = {
  id: string;
  campaign_id: string | null;
  state: string;
  scheduled_for: string;
  status: string;
  sent_at: string | null;
  propertyStatus: string;
};
type Row = Record<string, unknown>;

const TICK_MS = 5 * 60_000;
const iso = (ms: number) => new Date(ms).toISOString();

/** In-memory tables behind the queries one tick makes. */
function store(campaigns: Record<string, number>, messages: Message[], paused = new Set<string>()) {
  const from = (table: string) => {
    const tests: Array<(row: Row) => boolean> = [];
    let update: Row | null = null;
    let orderBy = "";
    let descending = false;
    let max = Infinity;
    let excludedStates: string[] = [];
    let dueBefore = "";
    let skipPaused = false;
    const run = () => {
      if (table === "campaigns") {
        const rows = Object.entries(campaigns).map(([id, pace_seconds]) => ({ id, pace_seconds }));
        if (!dueBefore) return rows.filter((row) => tests.every((test) => test(row)));
        return rows.filter((row) => !(skipPaused && paused.has(row.id))).flatMap((row) => {
          const head = messages
            .filter((m) => m.campaign_id === row.id && m.status === "queued" && m.scheduled_for <= dueBefore && !excludedStates.includes(m.state))
            .sort((a, b) => (a.scheduled_for < b.scheduled_for ? -1 : 1))[0];
          return head ? [{ ...row, messages: [{ id: head.id, properties: { state: head.state } }] }] : [];
        });
      }
      if (table !== "messages") return [];
      const matched = (messages as unknown as Row[]).filter((row) => tests.every((test) => test(row)));
      if (update) matched.forEach((row) => Object.assign(row, update));
      else if (orderBy) {
        matched.sort((a, b) => (String(a[orderBy]) < String(b[orderBy]) ? -1 : 1) * (descending ? -1 : 1));
      }
      return matched.slice(0, max).map((row) => ({ ...row }));
    };
    const read = (row: Row, key: string) => (key === "properties.status" ? row.propertyStatus : row[key]);
    const where = (key: string, test: (value: unknown) => boolean) => {
      if (!key.startsWith("messages.") && !key.startsWith("metadata->")) tests.push((row) => test(read(row, key)));
      return builder;
    };
    const builder: Record<string, unknown> = {
      select: () => builder,
      or: () => builder,
      eq: (key: string, value: unknown) => (key === "channel" || key === "direction" ? builder : where(key, (v) => v === value)),
      neq: (key: string, value: unknown) => {
        if (table === "campaigns" && key === "status" && value === "paused") {
          skipPaused = true;
          return builder;
        }
        return where(key, (v) => v !== value);
      },
      is: (key: string) => where(key, (v) => v === null),
      in: (key: string, values: unknown[]) => where(key, (v) => values.includes(v)),
      lt: (key: string, value: string) => where(key, (v) => String(v) < value),
      gte: () => builder,
      lte: (key: string, value: string) => {
        if (key === "messages.scheduled_for") dueBefore = value;
        return where(key, (v) => String(v) <= value);
      },
      not: (key: string, op: string, value: string) => {
        if (op === "in") {
          excludedStates = value.slice(1, -1).split(",");
          return builder;
        }
        return where(key, (v) => v != null);
      },
      order: (key: string, o: { ascending: boolean }) => {
        orderBy ||= key;
        descending = !o.ascending;
        return builder;
      },
      limit: (n: number) => { max = n; return builder; },
      update: (payload: Row) => { update = payload; return builder; },
      maybeSingle: async () => ({ data: run()[0] ?? null, error: null }),
      then: (resolve: (v: unknown) => unknown) => Promise.resolve({ data: run(), error: null }).then(resolve),
    };
    return builder;
  };
  return { from } as never;
}

const queued = (id: string, over: Partial<Message> & { scheduled_for: string }): Message => ({
  id, campaign_id: "camp", state: "MO", status: "queued", sent_at: null, propertyStatus: "prospect", ...over,
});

const advance = async (ms: number) => { vi.setSystemTime(Date.now() + ms); };

/** Run the 5-minute cron from `start` until `end`. */
async function runCron(client: never, start: number, end: number) {
  for (let at = start; at < end; at += TICK_MS) {
    vi.setSystemTime(at);
    await runSequenceTick(client, { sleep: advance });
  }
}

describe("campaign drain", () => {
  let sends: Array<{ id: string; campaign: string | null; at: number }>;

  /** Stand-in for the provider path, with the real pace guard and window. */
  function useRows(messages: Message[], client: never) {
    send.releaseQueuedMessage.mockImplementation(async (_client: never, id: string) => {
      const row = messages.find((m) => m.id === id)!;
      if (row.campaign_id) {
        if (!checkCampaignSendWindow(row.state).ok) return { status: "blocked_quiet_hours", reason: "closed" };
        const { retryAt } = await campaignPaceRetryAt(client, { campaignId: row.campaign_id, messageId: id, pendingStaleMs: 900_000 });
        if (retryAt) return { status: "blocked_not_due", messageId: id, retryAt };
      }
      sends.push({ id, campaign: row.campaign_id, at: Date.now() });
      Object.assign(row, { status: "sent", sent_at: iso(Date.now()) });
      await advance(400);
      return { status: "sent", messageId: id, externalId: `ext-${id}` };
    });
  }

  function expectPaced(campaign: string, paceSeconds: number) {
    const times = sends.filter((s) => s.campaign === campaign).map((s) => s.at);
    for (let i = 1; i < times.length; i += 1) {
      expect(times[i] - times[i - 1]).toBeGreaterThanOrEqual(paceSeconds * 1000);
    }
    return times;
  }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    sends = [];
    send.releaseQueuedMessage.mockReset();
    send.failQueuedMessage.mockReset();
  });
  afterEach(() => { vi.useRealTimers(); });

  // June: Central is UTC-5, so 10:00 is 15:00Z and 19:00 is 00:00Z.
  const CENTRAL_OPEN = Date.parse("2026-06-15T15:00:00Z");
  const EASTERN_OPEN = CENTRAL_OPEN - 3_600_000;

  it("overdue overnight backlog: nothing before 10:00, then one text per pace interval per campaign", async () => {
    // Two campaigns with 15 hours of rows already overdue at the first open.
    const rows = (campaign: string, paceSeconds: number) =>
      Array.from({ length: (15 * 3600) / paceSeconds }, (_, i) =>
        queued(`${campaign}-${i}`, { campaign_id: campaign, scheduled_for: iso(CENTRAL_OPEN - 15 * 3_600_000 + i * paceSeconds * 1000) }));
    const messages = [...rows("slow", 600), ...rows("fast", 60)];
    const client = store({ slow: 600, fast: 60 }, messages);
    useRows(messages, client);

    await runCron(client, CENTRAL_OPEN - 2 * TICK_MS, CENTRAL_OPEN + 3_600_000);

    const slow = expectPaced("slow", 600);
    const fast = expectPaced("fast", 60);
    expect(Math.min(...slow, ...fast)).toBeGreaterThanOrEqual(CENTRAL_OPEN);
    expect(slow.length).toBeGreaterThanOrEqual(5);
    expect(slow.length).toBeLessThanOrEqual(6);
    expect(fast.length).toBeGreaterThanOrEqual(45);
    expect(fast.length).toBeLessThanOrEqual(60);
    // Oldest first, and waiting rows keep their place.
    expect(sends.filter((s) => s.campaign === "slow").map((s) => s.id)).toEqual(slow.map((_, i) => `slow-${i}`));
    expect(messages.find((m) => m.id === "slow-50")!.scheduled_for).toBe(iso(CENTRAL_OPEN - 15 * 3_600_000 + 50 * 600_000));
  });

  it("stops at 19:00 and resumes at pace the next morning", async () => {
    const close = Date.parse("2026-06-16T00:00:00Z");
    const messages = Array.from({ length: 200 }, (_, i) => queued(`m-${i}`, { scheduled_for: iso(close - 7_200_000 + i * 300_000) }));
    const client = store({ camp: 300 }, messages);
    useRows(messages, client);

    await runCron(client, close - 1_800_000, close + 16 * 3_600_000);

    const times = expectPaced("camp", 300);
    const reopen = close + 15 * 3_600_000;
    expect(times.every((at) => at < close || at >= reopen)).toBe(true);
    expect(times.filter((at) => at >= reopen).length).toBeLessThanOrEqual(12);
    expect(times.filter((at) => at >= reopen).length).toBeGreaterThanOrEqual(10);
  });

  it("does not catch up after the cron stops for two hours mid-day", async () => {
    const messages = Array.from({ length: 200 }, (_, i) => queued(`m-${i}`, { scheduled_for: iso(CENTRAL_OPEN + i * 120_000) }));
    const client = store({ camp: 120 }, messages);
    useRows(messages, client);

    await runCron(client, CENTRAL_OPEN, CENTRAL_OPEN + 1_800_000);
    const resume = CENTRAL_OPEN + 1_800_000 + 7_200_000;
    await runCron(client, resume, resume + 1_800_000);

    const times = expectPaced("camp", 120);
    expect(times.filter((at) => at >= resume).length).toBeLessThanOrEqual(15);
  });

  it("two time zones: Eastern goes out while Central waits, both at one shared pace", async () => {
    // Central rows are older, so they would block Eastern if order alone decided.
    const messages = [
      ...Array.from({ length: 40 }, (_, i) => queued(`ct-${i}`, { state: "MO", scheduled_for: iso(EASTERN_OPEN - 7_200_000 + i * 1000) })),
      ...Array.from({ length: 40 }, (_, i) => queued(`et-${i}`, { state: "IN", scheduled_for: iso(EASTERN_OPEN - 3_600_000 + i * 1000) })),
    ];
    const client = store({ camp: 240 }, messages);
    useRows(messages, client);

    await runCron(client, EASTERN_OPEN - TICK_MS, CENTRAL_OPEN + 3_600_000);

    expectPaced("camp", 240);
    const eastern = sends.filter((s) => s.id.startsWith("et-"));
    const central = sends.filter((s) => s.id.startsWith("ct-"));
    expect(eastern.length).toBeGreaterThan(5);
    expect(central.length).toBeGreaterThan(5);
    expect(Math.min(...eastern.map((s) => s.at))).toBeGreaterThanOrEqual(EASTERN_OPEN);
    expect(Math.min(...central.map((s) => s.at))).toBeGreaterThanOrEqual(CENTRAL_OPEN);
  });

  it("non-campaign texts go out in the first pass at 08:30, ahead of a huge closed campaign backlog", async () => {
    const at830 = CENTRAL_OPEN - 5_400_000;
    const messages = [
      ...Array.from({ length: 1000 }, (_, i) => queued(`c-${i}`, { scheduled_for: iso(at830 - 36_000_000 + i) })),
      ...Array.from({ length: 5 }, (_, i) => queued(`reply-${i}`, { campaign_id: null, scheduled_for: iso(at830 - 1000) })),
    ];
    const client = store({ camp: 60 }, messages);
    useRows(messages, client);
    vi.setSystemTime(at830);

    const summary = await runSequenceTick(client, { sleep: advance });

    expect(summary.drained).toBe(5);
    expect(sends.map((s) => s.id)).toEqual(["reply-0", "reply-1", "reply-2", "reply-3", "reply-4"]);
    expect(sends.at(-1)!.at - at830).toBeLessThan(5_000);
    expect(send.releaseQueuedMessage).toHaveBeenCalledTimes(5);
  });

  it("a row that errors steps aside and still uses the campaign's slot", async () => {
    const messages = [0, 1, 2].map((i) => queued(`m-${i}`, { scheduled_for: iso(CENTRAL_OPEN - 10_000 + i) }));
    const client = store({ camp: 60 }, messages);
    useRows(messages, client);
    const deliver = send.releaseQueuedMessage.getMockImplementation()!;
    send.releaseQueuedMessage.mockImplementation(async (c: never, id: string) => {
      if (id === "m-0") throw new Error("synthetic failure");
      return deliver(c, id);
    });
    vi.setSystemTime(CENTRAL_OPEN);

    await runSequenceTick(client, { sleep: advance });

    expect(sends.map((s) => s.id)).toEqual(["m-1", "m-2"]);
    expect(sends[0].at - CENTRAL_OPEN).toBeGreaterThanOrEqual(60_000);
    expectPaced("camp", 60);
    expect(messages[0].status).toBe("queued");
  });

  it("stops at once when messaging is switched off, leaving rows untouched", async () => {
    const messages = [queued("m-0", { scheduled_for: iso(CENTRAL_OPEN - 1000) })];
    const before = { ...messages[0] };
    send.releaseQueuedMessage.mockResolvedValue({ status: "blocked_provider_off", reason: "off" });
    vi.setSystemTime(CENTRAL_OPEN);
    await runSequenceTick(store({ camp: 60 }, messages), { sleep: advance });
    expect(send.releaseQueuedMessage).toHaveBeenCalledTimes(1);
    expect(messages[0]).toEqual(before);
  });

  it("re-stamps long-waiting texts on leads only, so My Leads does not call them stuck", async () => {
    const night = CENTRAL_OPEN - 7_200_000;
    const old = iso(night - 3_600_000);
    const messages = [
      queued("lead", { scheduled_for: old, propertyStatus: "lead" }),
      queued("prospect", { scheduled_for: old }),
    ];
    vi.setSystemTime(night);
    await runSequenceTick(store({ camp: 60 }, messages), { sleep: advance });
    expect(messages.map((m) => m.scheduled_for)).toEqual([iso(night), old]);
    expect(send.releaseQueuedMessage).not.toHaveBeenCalled();
  });

  describe("a text that cannot send never holds up the rest", () => {
    /** `blocked` rows get that outcome and stay queued, the worst case; others send. */
    function useBlocked(messages: Message[], client: never, blocked: Record<string, Row>) {
      useRows(messages, client);
      const deliver = send.releaseQueuedMessage.getMockImplementation()!;
      send.releaseQueuedMessage.mockImplementation(async (c: never, id: string) => blocked[id] ?? deliver(c, id));
      send.failQueuedMessage.mockImplementation(async (_c: never, id: string) => {
        const row = messages.find((m) => m.id === id)!;
        if (row.status === "queued") row.status = "failed";
      });
    }
    const attemptsOn = (id: string) => send.releaseQueuedMessage.mock.calls.filter((call) => call[1] === id).length;
    const three = () => [0, 1, 2].map((i) => queued(`m-${i}`, { scheduled_for: iso(CENTRAL_OPEN - 10_000 + i) }));

    it.each([
      ["landline", { status: "blocked_landline", reason: "landline" }],
      ["suppressed co-owner", { status: "blocked_automated_suppressed", messageId: "m-0", reason: "dnc", source: "outreach_dispo" }],
      ["opted out", { status: "blocked_no_consent", reason: "opted out", consentState: "opted_out" }],
      ["dead lead", { status: "blocked_terminal_dispo", reason: "dead", source: "outreach_dispo" }],
    ])("%s first in line: failed once, the next texts still go out at pace", async (_name, outcome) => {
      const messages = three();
      const client = store({ camp: 60 }, messages);
      useBlocked(messages, client, { "m-0": outcome });
      vi.setSystemTime(CENTRAL_OPEN);

      await runSequenceTick(client, { sleep: advance });

      expect(messages[0].status).toBe("failed");
      expect(attemptsOn("m-0")).toBe(1);
      expect(sends.map((s) => s.id)).toEqual(["m-1", "m-2"]);
      expectPaced("camp", 60);
    });

    it("a landline whose fail write is lost still steps aside", async () => {
      const messages = three();
      const client = store({ camp: 60 }, messages);
      useBlocked(messages, client, { "m-0": { status: "blocked_landline", reason: "landline" } });
      send.failQueuedMessage.mockResolvedValue(undefined);
      vi.setSystemTime(CENTRAL_OPEN);
      await runSequenceTick(client, { sleep: advance });
      expect(attemptsOn("m-0")).toBe(1);
      expect(sends.map((s) => s.id)).toEqual(["m-1", "m-2"]);
    });

    it.each([
      "blocked_quiet_hours", "blocked_fresh_state_unavailable", "blocked_before_provider", "blocked_no_approved_sender",
      "blocked_no_phone", "blocked_sequence_authorization", "provider_deferred", "provider_failed", "provider_unknown",
      "contact_not_found", "property_not_found", "queued", "paused", "skipped_duplicate_destination", "db_error",
    ])("%s with the row left queued: tried once, moved 30 minutes back, next text goes out", async (status) => {
      const messages = three();
      const client = store({ camp: 60 }, messages);
      useBlocked(messages, client, { "m-0": { status, messageId: "m-0", reason: "synthetic", error: "synthetic" } });
      vi.setSystemTime(CENTRAL_OPEN);
      await runSequenceTick(client, { sleep: advance });
      expect(attemptsOn("m-0")).toBe(1);
      expect(messages[0]).toMatchObject({ status: "queued", scheduled_for: iso(CENTRAL_OPEN + 1_800_000) });
      expect(sends.map((s) => s.id)).toEqual(["m-1", "m-2"]);
    });

    it("keeps a retry time the release already set", async () => {
      const messages = three();
      const client = store({ camp: 60 }, messages);
      useRows(messages, client);
      const deliver = send.releaseQueuedMessage.getMockImplementation()!;
      const retryAt = iso(CENTRAL_OPEN + 600_000);
      send.releaseQueuedMessage.mockImplementation(async (c: never, id: string) => {
        if (id !== "m-0") return deliver(c, id);
        messages[0].scheduled_for = retryAt;
        return { status: "provider_deferred", messageId: id, error: "synthetic", attempt: 1, retryAt };
      });
      vi.setSystemTime(CENTRAL_OPEN);
      await runSequenceTick(client, { sleep: advance });
      expect(messages[0].scheduled_for).toBe(retryAt);
      expect(sends.map((s) => s.id)).toEqual(["m-1", "m-2"]);
    });

    const twoCampaigns = () => ["held", "live"].flatMap((campaign_id) =>
      Array.from({ length: 300 }, (_, i) => queued(`${campaign_id}-${i}`, { campaign_id, scheduled_for: iso(CENTRAL_OPEN - 3_600_000 + i) })));

    it("a paused campaign costs nothing, keeps its rows as they were, and the active one keeps its pace", async () => {
      const messages = twoCampaigns();
      const before = structuredClone(messages.filter((m) => m.campaign_id === "held"));
      const paused = new Set(["held"]);
      const client = store({ held: 30, live: 30 }, messages, paused);
      useRows(messages, client);
      vi.setSystemTime(CENTRAL_OPEN);

      const summary = await runSequenceTick(client, { sleep: advance });

      expect(sends.length).toBeGreaterThanOrEqual(7);
      expect(sends.every((s) => s.campaign === "live")).toBe(true);
      expect(summary.dueMessagesSelected).toBe(sends.length);
      expectPaced("live", 30);
      expect(messages.filter((m) => m.campaign_id === "held")).toEqual(before);

      // Un-paused with every row overdue: still one text per interval.
      paused.clear();
      await runCron(client, CENTRAL_OPEN + TICK_MS, CENTRAL_OPEN + 3 * TICK_MS);
      expect(expectPaced("held", 30).length).toBeGreaterThanOrEqual(14);
    });

    it("a campaign paused mid-tick is tried once, then left for the tick", async () => {
      const messages = twoCampaigns();
      const client = store({ held: 30, live: 30 }, messages);
      useBlocked(messages, client, Object.fromEntries(
        messages.filter((m) => m.campaign_id === "held").map((m) => [m.id, { status: "blocked_campaign_paused", reason: "paused" }])));
      vi.setSystemTime(CENTRAL_OPEN);

      const summary = await runSequenceTick(client, { sleep: advance });

      expect(summary.drainOutcomes.blocked_campaign_paused).toBe(1);
      expect(messages[0].scheduled_for).toBe(iso(CENTRAL_OPEN - 3_600_000));
      expect(sends.length).toBeGreaterThanOrEqual(7);
      expectPaced("live", 30);
    });

    it.each([
      ["unknown state", { status: "blocked_quiet_hours", reason: "unknown state" }],
      ["landline", { status: "blocked_landline", reason: "landline" }],
      ["paused", { status: "blocked_campaign_paused", reason: "paused" }],
      ["stale retry time", { status: "blocked_not_due", messageId: "x", retryAt: iso(CENTRAL_OPEN - 1000) }],
      ["unreadable retry time", { status: "blocked_not_due", messageId: "x", retryAt: "" }],
    ])("every row blocked (%s): the tick waits between tries and ends in time", async (name, outcome) => {
      const messages = twoCampaigns();
      const client = store({ held: 30, live: 30 }, messages);
      useBlocked(messages, client, Object.fromEntries(messages.map((m) => [m.id, outcome])));
      vi.setSystemTime(CENTRAL_OPEN);
      const waits: number[] = [];

      const summary = await runSequenceTick(client, {
        drainLimit: 10_000,
        sleep: async (ms) => { waits.push(ms); await advance(ms); },
      });

      expect(sends).toEqual([]);
      expect(waits.every((ms) => ms >= 1_000)).toBe(true);
      expect(summary.dueMessagesSelected).toBeLessThanOrEqual(2 * (waits.length + 1));
      expect(summary.dueMessagesSelected).toBeLessThanOrEqual(name.includes("retry time") ? 480 : 16);
      expect(Date.now() - CENTRAL_OPEN).toBeLessThanOrEqual(240_000);
    });
  });
});
