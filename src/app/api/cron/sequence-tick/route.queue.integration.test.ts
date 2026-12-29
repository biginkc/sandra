import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const telemetry = vi.hoisted(() => ({ reportError: vi.fn() }));
vi.mock("@/lib/errors/report", () => ({ reportError: telemetry.reportError }));

import { ProviderError } from "@/lib/errors/classes";
import { createTestClient } from "@tests/integration/client";
import { getCanonicalTestOrgId } from "@tests/integration/fixtures/multi-user";
import { resetTenantTables } from "@tests/integration/reset";
import {
  getMockMessageLog,
  MockMessagingProvider,
  resetMockState,
} from "@/lib/messaging/providers/mock";
import {
  MOCK_SENDER_PRIMARY,
  seedSenderCatalog,
} from "@tests/integration/delivery";

import { DRAIN_BATCH_SIZE, runSequenceTick } from "./handlers";
import { releaseQueuedMessage } from "@/lib/messaging/send";
import type { Json } from "@/lib/supabase/types";
import type { SmsOutboundInput, SmsSendResult } from "@/lib/messaging/types";

const supabase = createTestClient();

const SAFE_NOW = new Date("2026-04-23T18:00:00Z");
const originalMockSend = MockMessagingProvider.prototype.sendSms;

async function getOrgId(): Promise<string> {
  return getCanonicalTestOrgId(supabase);
}

type FakeQueryResult = {
  data: unknown[] | null;
  error: { message: string } | null;
};

function fakeQuery(result: FakeQueryResult) {
  const query = {
    select: () => query,
    eq: () => query,
    not: () => query,
    is: () => query,
    neq: () => query,
    lt: () => query,
    lte: () => query,
    order: () => query,
    limit: () => Promise.resolve(result),
  };
  return query;
}

async function seedLead(opts: {
  phone: string;
  state?: string;
  optOut?: boolean;
}): Promise<{ propertyId: string; contactId: string }> {
  const { data: contact } = await supabase
    .from("contacts")
    .insert({
      first_name: "Queue",
      last_name: "Test",
      phone_1: opts.phone,
      phone_1_type: "mobile",
    })
    .select("id")
    .single();
  if (!contact) throw new Error("contact seed failed");

  await supabase.from("consent_events").insert({
    contact_id: contact.id,
    channel: "sms",
    event_type: opts.optOut ? "opt_out" : "opt_in_marketing_written",
    source: "test-seed",
  });

  const { data: property } = await supabase
    .from("properties")
    .insert({
      address: "1 Queue Ln",
      state: opts.state ?? "MO",
      status: "prospect",
      homeowner_contact_id: contact.id,
    })
    .select("id")
    .single();
  if (!property) throw new Error("property seed failed");

  return { propertyId: property.id, contactId: contact.id };
}

async function seedQueuedMessage(opts: {
  propertyId: string;
  contactId: string;
  toPhone: string;
  scheduledFor: Date | null;
  status?: string;
  body?: string;
  metadata?: Json;
  fromPhone?: string | null;
}): Promise<string> {
  // Current BMH production policy rejects anonymous first-touch outbound
  // rows. These queue-drain fixtures intentionally have no conversation
  // history, so give every synthetic body the approved opening identity while
  // preserving the behavior-specific text each test is exercising.
  const body = opts.body ?? "Queued test message";
  const { data, error } = await supabase
    .from("messages")
    .insert({
      channel: "sms",
      direction: "outbound",
      status: opts.status ?? "queued",
      provider: "mock",
      contact_id: opts.contactId,
      property_id: opts.propertyId,
      from_address:
        opts.fromPhone === undefined ? MOCK_SENDER_PRIMARY : opts.fromPhone,
      to_address: opts.toPhone,
      body: body.includes("Mel with BMH")
        ? body
        : body.startsWith("FAIL-")
          ? body.replace(/^(FAIL-[A-Z_]+)/, "$1: Mel with BMH")
          : `Mel with BMH: ${body}`,
      scheduled_for: opts.scheduledFor?.toISOString() ?? null,
      metadata: opts.metadata ?? null,
    })
    .select("id")
    .single();
  if (!data) throw new Error(`message seed failed: ${error?.message}`);
  return data.id;
}

describe("runSequenceTick — queue drain (integration)", () => {
  beforeEach(async () => {
    telemetry.reportError.mockClear();
    await resetTenantTables(supabase);
    resetMockState();
    await seedSenderCatalog(supabase, await getOrgId(), [MOCK_SENDER_PRIMARY]);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(SAFE_NOW);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("no-ops cleanly when there are no queued messages due", async () => {
    const summary = await runSequenceTick(supabase);
    expect(summary.dueMessagesSelected).toBe(0);
    expect(summary.drainLimitHit).toBe(false);
    expect(summary.processed).toBe(0);
    expect(summary.drained).toBe(0);
    expect(getMockMessageLog()).toHaveLength(0);
  });

  it("keeps the production default drain cap at 240 queued messages", () => {
    expect(DRAIN_BATCH_SIZE).toBe(240);
  });

  it("releases a queued message whose scheduled_for <= now", async () => {
    const { propertyId, contactId } = await seedLead({
      phone: "+18165550101",
    });
    const pastTime = new Date(SAFE_NOW.getTime() - 60 * 60_000);
    const msgId = await seedQueuedMessage({
      propertyId,
      contactId,
      toPhone: "+18165550101",
      scheduledFor: pastTime,
    });

    const summary = await runSequenceTick(supabase);
    expect(summary.dueMessagesSelected).toBe(1);
    expect(summary.drained).toBe(1);

    const { data: msg } = await supabase
      .from("messages")
      .select("status")
      .eq("id", msgId)
      .single();
    expect(msg!.status).toBe("sent");
    expect(getMockMessageLog()).toHaveLength(1);
    expect(getMockMessageLog()[0].to).toBe("+18165550101");
  });

  it("does not release a message whose scheduled_for is in the future", async () => {
    const { propertyId, contactId } = await seedLead({
      phone: "+18165550102",
    });
    const futureTime = new Date(SAFE_NOW.getTime() + 60 * 60_000);
    const msgId = await seedQueuedMessage({
      propertyId,
      contactId,
      toPhone: "+18165550102",
      scheduledFor: futureTime,
    });

    const summary = await runSequenceTick(supabase);
    expect(summary.drained).toBe(0);

    const { data: msg } = await supabase
      .from("messages")
      .select("status")
      .eq("id", msgId)
      .single();
    expect(msg!.status).toBe("queued");
    expect(getMockMessageLog()).toHaveLength(0);
  });

  it("ignores already-sent messages — drain query only touches status='queued'", async () => {
    const { propertyId, contactId } = await seedLead({
      phone: "+18165550103",
    });
    const pastTime = new Date(SAFE_NOW.getTime() - 60 * 60_000);
    await seedQueuedMessage({
      propertyId,
      contactId,
      toPhone: "+18165550103",
      scheduledFor: pastTime,
      status: "sent",
    });

    const summary = await runSequenceTick(supabase);
    expect(summary.drained).toBe(0);
    expect(getMockMessageLog()).toHaveLength(0);
  });

  it("does not send to opted-out contacts — drain terminal-fails the row", async () => {
    const { propertyId, contactId } = await seedLead({
      phone: "+18165550104",
      optOut: true,
    });
    const pastTime = new Date(SAFE_NOW.getTime() - 60 * 60_000);
    const msgId = await seedQueuedMessage({
      propertyId,
      contactId,
      toPhone: "+18165550104",
      scheduledFor: pastTime,
    });

    await runSequenceTick(supabase);

    // releaseQueuedMessage returns blocked_no_consent; the drain then
    // terminal-fails the row — it can never send, so leaving it queued
    // would poison queued counts and the oldest-first head forever.
    const { data: msg } = await supabase
      .from("messages")
      .select("status, error_message")
      .eq("id", msgId)
      .single();
    expect(msg!.status).toBe("failed");
    expect(msg!.error_message).toMatch(/opted out/i);
    expect(getMockMessageLog()).toHaveLength(0);
  });

  it("caps the drain at the configured limit when more messages are due", async () => {
    const { propertyId, contactId } = await seedLead({
      phone: "+18165550105",
    });
    const pastTime = new Date(SAFE_NOW.getTime() - 60 * 60_000);

    // Each queued message needs a unique body so mock externalIds don't clash.
    for (let i = 0; i < 4; i++) {
      await seedQueuedMessage({
        propertyId,
        contactId,
        toPhone: "+18165550105",
        scheduledFor: pastTime,
        body: `Cap test message ${i}`,
      });
    }

    const summary = await runSequenceTick(supabase, { drainLimit: 3 });
    expect(summary.dueMessagesSelected).toBe(3);
    expect(summary.drainLimitHit).toBe(true);
    expect(summary.drained).toBe(3);
    expect(summary.budgetExhausted).toBe(false);

    const { count } = await supabase
      .from("messages")
      .select("*", { count: "exact", head: true })
      .eq("status", "queued");
    expect(count).toBe(1);
  });

  it("fails the tick when the due queued message query errors", async () => {
    let messageQueries = 0;
    const failingSupabase = {
      from(table: string) {
        if (table === "sequence_enrollments") {
          return fakeQuery({ data: [], error: null });
        }
        messageQueries += 1;
        return messageQueries === 1
          ? fakeQuery({ data: [], error: null })
          : fakeQuery({
              data: null,
              error: { message: "messages query failed" },
            });
      },
    } as unknown as Parameters<typeof runSequenceTick>[0];

    await expect(runSequenceTick(failingSupabase)).rejects.toThrow(
      "fetch due queued messages failed: messages query failed",
    );
  });

  it("terminal-fails stale pending provider attempts without re-sending", async () => {
    const { propertyId, contactId } = await seedLead({
      phone: "+18165550116",
    });
    const stalePendingAt = new Date(SAFE_NOW.getTime() - 20 * 60_000);
    const msgId = await seedQueuedMessage({
      propertyId,
      contactId,
      toPhone: "+18165550116",
      scheduledFor: new Date(SAFE_NOW.getTime() - 60 * 60_000),
      status: "pending",
      metadata: {
        providerAttempt: {
          pendingAt: stalePendingAt.toISOString(),
          maxPendingMs: 15 * 60_000,
        },
      },
    });

    const summary = await runSequenceTick(supabase);
    expect(summary.stalePendingFailed).toBe(1);
    expect(summary.drained).toBe(0);
    expect(getMockMessageLog()).toHaveLength(0);
    expect(telemetry.reportError).toHaveBeenCalledWith(
      expect.objectContaining({ message: "SMS provider attempts expired with unknown outcome" }),
      {
        tags: {
          surface: "cron_sequence_tick_provider_attempt_recovery",
          kind: "stale_pending_terminal",
        },
        extra: { count: 1 },
      },
    );
    const repeat = await runSequenceTick(supabase);
    expect(repeat.stalePendingFailed).toBe(0);
    expect(telemetry.reportError).toHaveBeenCalledTimes(1);

    const { data: msg } = await supabase
      .from("messages")
      .select("status, failed_at, error_message, metadata")
      .eq("id", msgId)
      .single();
    expect(msg?.status).toBe("failed");
    expect(new Date(msg!.failed_at!).getTime()).toBe(SAFE_NOW.getTime());
    expect(msg?.error_message).toMatch(/failed without re-sending/i);
    expect(msg?.metadata).toMatchObject({
      providerAttempt: {
        terminal: true,
        recoveryReason: "stale_pending_provider_attempt",
      },
    });
  });

  it("recovers stale stamped pending rows even when many fresh rows exist", async () => {
    const { propertyId, contactId } = await seedLead({
      phone: "+18165550118",
    });
    const freshPendingAt = new Date(SAFE_NOW.getTime() - 5 * 60_000);
    const stalePendingAt = new Date(SAFE_NOW.getTime() - 20 * 60_000);
    const rows = Array.from({ length: DRAIN_BATCH_SIZE }, (_, i) => ({
      channel: "sms",
      direction: "outbound",
      status: "pending",
      provider: "mock",
      contact_id: contactId,
      property_id: propertyId,
      to_address: "+18165550118",
      body: `fresh pending ${i}`,
      scheduled_for: new Date(SAFE_NOW.getTime() - 60 * 60_000).toISOString(),
      metadata: {
        providerAttempt: {
          pendingAt: freshPendingAt.toISOString(),
          maxPendingMs: 15 * 60_000,
        },
      },
    }));
    const { error: bulkError } = await supabase.from("messages").insert(rows);
    if (bulkError) throw new Error(`fresh pending seed failed: ${bulkError.message}`);
    const staleId = await seedQueuedMessage({
      propertyId,
      contactId,
      toPhone: "+18165550118",
      scheduledFor: new Date(SAFE_NOW.getTime() - 60 * 60_000),
      status: "pending",
      body: "stale pending behind fresh page",
      metadata: {
        providerAttempt: {
          pendingAt: stalePendingAt.toISOString(),
          maxPendingMs: 15 * 60_000,
        },
      },
    });

    const summary = await runSequenceTick(supabase);
    expect(summary.stalePendingFailed).toBe(1);

    const { data: stale } = await supabase
      .from("messages")
      .select("status")
      .eq("id", staleId)
      .single();
    expect(stale?.status).toBe("failed");
  });

  it("leaves fresh or unstamped pending rows alone", async () => {
    const { propertyId, contactId } = await seedLead({
      phone: "+18165550117",
    });
    await seedQueuedMessage({
      propertyId,
      contactId,
      toPhone: "+18165550117",
      scheduledFor: new Date(SAFE_NOW.getTime() - 60 * 60_000),
      status: "pending",
      metadata: {
        providerAttempt: {
          pendingAt: new Date(SAFE_NOW.getTime() - 5 * 60_000).toISOString(),
          maxPendingMs: 15 * 60_000,
        },
      },
    });
    await seedQueuedMessage({
      propertyId,
      contactId,
      toPhone: "+18165550117",
      scheduledFor: new Date(SAFE_NOW.getTime() - 60 * 60_000),
      status: "pending",
      metadata: { legacy: true },
      body: "legacy unstamped pending",
    });

    const summary = await runSequenceTick(supabase);
    expect(summary.stalePendingFailed).toBe(0);

    const { count } = await supabase
      .from("messages")
      .select("*", { count: "exact", head: true })
      .eq("status", "pending");
    expect(count).toBe(2);
  });

  it("stops draining when the time budget is exhausted and leaves the rest queued", async () => {
    const { propertyId, contactId } = await seedLead({
      phone: "+18165550106",
    });
    const pastTime = new Date(SAFE_NOW.getTime() - 60 * 60_000);
    for (let i = 0; i < 2; i++) {
      await seedQueuedMessage({
        propertyId,
        contactId,
        toPhone: "+18165550106",
        scheduledFor: pastTime,
        body: `Budget test message ${i}`,
      });
    }

    // budgetMs: 0 → the guard trips before any enrollment or release work.
    const summary = await runSequenceTick(supabase, { budgetMs: 0 });
    expect(summary.budgetExhausted).toBe(true);
    expect(summary.drained).toBe(0);
    expect(summary.processed).toBe(0);

    // Nothing sent, nothing stranded mid-flight — all rows still queued.
    const { count } = await supabase
      .from("messages")
      .select("*", { count: "exact", head: true })
      .eq("status", "queued");
    expect(count).toBe(2);
    expect(getMockMessageLog()).toHaveLength(0);
  });

  it("lets two real clients race one queued claim but invokes the provider once", async () => {
    const { propertyId, contactId } = await seedLead({
      phone: "+18165550119",
    });
    const msgId = await seedQueuedMessage({
      propertyId,
      contactId,
      toPhone: "+18165550119",
      scheduledFor: new Date(SAFE_NOW.getTime() - 60 * 60_000),
      body: "synchronized queued claim",
    });

    let releaseProvider!: () => void;
    let providerStarted!: () => void;
    const providerReached = new Promise<void>((resolve) => {
      providerStarted = resolve;
    });
    const providerRelease = new Promise<void>((resolve) => {
      releaseProvider = resolve;
    });
    const providerSpy = vi
      .spyOn(MockMessagingProvider.prototype, "sendSms")
      .mockImplementation(async function (
        this: MockMessagingProvider,
        input: SmsOutboundInput,
      ): Promise<SmsSendResult> {
        providerStarted();
        await providerRelease;
        return originalMockSend.call(this, input);
      });

    const first = runSequenceTick(createTestClient());
    await providerReached;
    const second = runSequenceTick(createTestClient());
    await second;
    releaseProvider();
    const [firstSummary] = await Promise.all([first]);

    expect(firstSummary.drained).toBe(1);
    expect(providerSpy).toHaveBeenCalledTimes(1);
    expect(getMockMessageLog()).toHaveLength(1);
    const { data: message } = await supabase
      .from("messages")
      .select("status")
      .eq("id", msgId)
      .single();
    expect(message?.status).toBe("sent");
  });

  it("stops after an in-flight provider call crosses the budget and leaves later rows queued", async () => {
    const { propertyId, contactId } = await seedLead({
      phone: "+18165550120",
    });
    const scheduledFor = new Date(SAFE_NOW.getTime() - 60 * 60_000);
    const firstId = await seedQueuedMessage({
      propertyId,
      contactId,
      toPhone: "+18165550120",
      scheduledFor,
      body: "budget in-flight first",
    });
    const secondId = await seedQueuedMessage({
      propertyId,
      contactId,
      toPhone: "+18165550120",
      scheduledFor,
      body: "budget in-flight second",
    });

    let releaseProvider!: () => void;
    let providerStarted!: () => void;
    const providerReached = new Promise<void>((resolve) => {
      providerStarted = resolve;
    });
    const providerRelease = new Promise<void>((resolve) => {
      releaseProvider = resolve;
    });
    vi.spyOn(MockMessagingProvider.prototype, "sendSms").mockImplementation(
      async function (
        this: MockMessagingProvider,
        input: SmsOutboundInput,
      ): Promise<SmsSendResult> {
        providerStarted();
        await providerRelease;
        return originalMockSend.call(this, input);
      },
    );

    const tick = runSequenceTick(supabase, { budgetMs: 1_000 });
    await providerReached;
    vi.setSystemTime(new Date(SAFE_NOW.getTime() + 2_000));
    releaseProvider();
    const summary = await tick;

    expect(summary.drained).toBe(1);
    expect(summary.budgetExhausted).toBe(true);
    expect(getMockMessageLog()).toHaveLength(1);
    const { data: messages } = await supabase
      .from("messages")
      .select("id, status")
      .in("id", [firstId, secondId]);
    expect(messages).toHaveLength(2);
    expect(messages?.filter((message) => message.status === "sent")).toHaveLength(1);
    expect(messages?.filter((message) => message.status === "queued")).toHaveLength(1);
  });

  it("defers blocked head-of-queue rows so eligible messages behind them still release", async () => {
    // Oldest due row: opted-out contact → release blocks, row stays queued.
    const blockedLead = await seedLead({
      phone: "+18165550107",
      optOut: true,
    });
    const blockedId = await seedQueuedMessage({
      propertyId: blockedLead.propertyId,
      contactId: blockedLead.contactId,
      toPhone: "+18165550107",
      scheduledFor: new Date(SAFE_NOW.getTime() - 2 * 60 * 60_000),
      body: "Starvation blocked head",
    });

    // Newer due row: eligible contact.
    const okLead = await seedLead({ phone: "+18165550108" });
    await seedQueuedMessage({
      propertyId: okLead.propertyId,
      contactId: okLead.contactId,
      toPhone: "+18165550108",
      scheduledFor: new Date(SAFE_NOW.getTime() - 60 * 60_000),
      body: "Starvation eligible tail",
    });

    // drainLimit 1 models the cap being fully consumed by the blocked
    // head. Tick 1 only reaches the opted-out row: nothing sends, and
    // the row is terminal-failed so it stops pinning the head slot.
    const tick1 = await runSequenceTick(supabase, { drainLimit: 1 });
    expect(tick1.drained).toBe(0);
    expect(tick1.drainOutcomes.blocked_terminal_dispo).toBe(1);

    const { data: blocked } = await supabase
      .from("messages")
      .select("status")
      .eq("id", blockedId)
      .single();
    expect(blocked!.status).toBe("failed");

    // Tick 2's oldest-first head slot is now free — the eligible row sends.
    // Pre-fix this re-selected the same blocked row forever (starvation).
    const tick2 = await runSequenceTick(supabase, { drainLimit: 1 });
    expect(tick2.drained).toBe(1);
    expect(getMockMessageLog()).toHaveLength(1);
    expect(getMockMessageLog()[0].to).toBe("+18165550108");
  });

  it("defers quiet-hours-blocked rows out of the due-window (still queued, later scheduled_for)", async () => {
    // 08:00Z = 3:00am Central — inside TCPA quiet hours for MO.
    const QUIET_NOW = new Date("2026-04-23T08:00:00Z");
    vi.setSystemTime(QUIET_NOW);

    const { propertyId, contactId } = await seedLead({
      phone: "+18165550109",
      state: "MO",
    });
    const msgId = await seedQueuedMessage({
      propertyId,
      contactId,
      toPhone: "+18165550109",
      scheduledFor: new Date(QUIET_NOW.getTime() - 60 * 60_000),
      body: "Quiet hours defer test",
    });

    const summary = await runSequenceTick(supabase);
    expect(summary.drained).toBe(0);
    expect(summary.drainOutcomes.blocked_quiet_hours).toBe(1);
    expect(getMockMessageLog()).toHaveLength(0);

    // Still queued — quiet-hours rows become sendable later — but pushed
    // out of the due-window so they stop occupying oldest-first slots.
    const { data: msg } = await supabase
      .from("messages")
      .select("status, scheduled_for")
      .eq("id", msgId)
      .single();
    expect(msg!.status).toBe("queued");
    expect(new Date(msg!.scheduled_for!).getTime()).toBeGreaterThan(
      QUIET_NOW.getTime(),
    );
  });

  it("releases overdue campaign rows one per pace interval, skipping closed time zones and never delaying replies", async () => {
    // 10:30am Eastern / 9:30am Central. sent_at is the real database clock,
    // so keep the pinned app clock ahead of it.
    vi.useRealTimers();
    const start = new Date(Date.UTC(new Date().getUTCFullYear() + 1, 5, 15, 14, 30));
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(start);

    const orgId = await getOrgId();
    const campaignIds: string[] = [];
    for (const name of ["Pace A", "Pace B"]) {
      const { data, error } = await supabase
        .from("campaigns")
        .insert({ org_id: orgId, name, channel: "sms", status: "completed", pace_seconds: 100 })
        .select("id")
        .single();
      if (!data) throw new Error(`campaign seed failed: ${error?.message}`);
      campaignIds.push(data.id);
    }
    const seed = async (phone: string, state: string, campaignId: string | null, overdueMinutes: number) => {
      const lead = await seedLead({ phone, state });
      const id = await seedQueuedMessage({
        ...lead,
        toPhone: phone,
        scheduledFor: new Date(start.getTime() - overdueMinutes * 60_000),
        metadata: { sendOrigin: campaignId ? "automated" : "manual" },
      });
      if (campaignId) {
        const { error } = await supabase.from("messages").update({ campaign_id: campaignId }).eq("id", id);
        if (error) throw new Error(error.message);
      }
      return id;
    };
    const [a, b] = campaignIds;
    // Central (closed) row is the oldest, so it must not block Indiana.
    const central = await seed("+18165550301", "MO", a, 600);
    for (let i = 0; i < 5; i += 1) await seed(`+1317555031${i}`, "IN", a, 500 - i);
    for (let i = 0; i < 5; i += 1) await seed(`+1317555032${i}`, "IN", b, 500 - i);
    await seed("+18165550330", "MO", null, 1);

    const waits: number[] = [];
    const summary = await runSequenceTick(supabase, {
      sleep: async (ms) => {
        waits.push(ms);
        vi.setSystemTime(Date.now() + ms);
      },
    });

    const sentTo = getMockMessageLog().map((m) => m.to);
    expect(sentTo[0]).toBe("+18165550330");
    // 240-second tick at one text per 100 seconds: 0s, 100s, 200s per campaign.
    expect(sentTo.filter((to) => to.startsWith("+1317555031"))).toEqual(["+13175550310", "+13175550311", "+13175550312"]);
    expect(sentTo.filter((to) => to.startsWith("+1317555032"))).toEqual(["+13175550320", "+13175550321", "+13175550322"]);
    expect(waits).toHaveLength(2);
    expect(summary.drained).toBe(7);
    const { data: waiting } = await supabase.from("messages").select("status, scheduled_for").eq("id", central).single();
    expect(waiting!.status).toBe("queued");
    expect(Date.parse(waiting!.scheduled_for!)).toBe(start.getTime() - 600 * 60_000);
  });

  it("landline and suppressed rows fail and step aside; a paused campaign is skipped untouched", async () => {
    vi.useRealTimers();
    // 10:30am Central; ahead of the real clock that stamps sent_at.
    const start = new Date(Date.UTC(new Date().getUTCFullYear() + 1, 5, 15, 15, 30));
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(start);

    const orgId = await getOrgId();
    const addCampaign = async (name: string, status: string) => {
      const { data, error } = await supabase
        .from("campaigns")
        .insert({ org_id: orgId, name, channel: "sms", status, pace_seconds: 50 })
        .select("id")
        .single();
      if (!data) throw new Error(`campaign seed failed: ${error?.message}`);
      return data.id;
    };
    const seed = async (phone: string, campaignId: string, overdueMinutes: number) => {
      const lead = await seedLead({ phone });
      const id = await seedQueuedMessage({
        ...lead,
        toPhone: phone,
        scheduledFor: new Date(start.getTime() - overdueMinutes * 60_000),
        metadata: { sendOrigin: "automated" },
      });
      const { error } = await supabase.from("messages").update({ campaign_id: campaignId }).eq("id", id);
      if (error) throw new Error(error.message);
      return { ...lead, id };
    };
    const live = await addCampaign("Live", "completed");
    const held = await addCampaign("Held", "paused");
    const landline = await seed("+18165550350", live, 500);
    await supabase.from("contacts").update({ phone_1_type: "landline" }).eq("id", landline.contactId);
    const suppressed = await seed("+18165550351", live, 499);
    await supabase.from("properties").update({ outreach_dispo: "nurture" }).eq("id", suppressed.propertyId);
    for (let i = 2; i < 8; i += 1) await seed(`+1816555035${i}`, live, 498 - i);
    for (let i = 0; i < 5; i += 1) await seed(`+1816555036${i}`, held, 600 - i);
    const heldRows = async () =>
      (await supabase.from("messages").select("id, status, scheduled_for, metadata").eq("campaign_id", held).order("id")).data;
    const before = await heldRows();

    const summary = await runSequenceTick(supabase, {
      sleep: async (ms) => { vi.setSystemTime(Date.now() + ms); },
    });

    // Slots at 0, 50, 100, 150 and 200 seconds: two blocked, three sent.
    expect(getMockMessageLog().map((m) => m.to)).toEqual(["+18165550352", "+18165550353", "+18165550354"]);
    expect(summary.dueMessagesSelected).toBe(5);
    expect(summary.drainOutcomes).toMatchObject({ blocked_landline: 1, blocked_automated_suppressed: 1, sent: 3 });
    const { data: blocked } = await supabase.from("messages").select("status").in("id", [landline.id, suppressed.id]);
    expect(blocked!.map((row) => row.status)).toEqual(["failed", "failed"]);
    expect(before).toHaveLength(5);
    expect(await heldRows()).toEqual(before);
  });

  it("pace guard holds a campaign row right after the campaign's last send, and across overlapping releases", async () => {
    vi.useRealTimers();
    vi.stubEnv("E2E_QUIET_HOURS_NOW", "2026-06-15T17:00:00Z");
    try {
      const orgId = await getOrgId();
      const { data: campaign } = await supabase
        .from("campaigns")
        .insert({ org_id: orgId, name: "Pace guard", channel: "sms", status: "completed", pace_seconds: 600 })
        .select("id")
        .single();
      const ids: string[] = [];
      for (let i = 0; i < 4; i += 1) {
        const phone = `+1816555034${i}`;
        const lead = await seedLead({ phone, state: "MO" });
        const id = await seedQueuedMessage({ ...lead, toPhone: phone, scheduledFor: new Date(Date.now() - 60_000), metadata: { sendOrigin: "automated" } });
        await supabase.from("messages").update({ campaign_id: campaign!.id }).eq("id", id);
        ids.push(id);
      }
      const outcomes = await Promise.all(ids.map((id) => releaseQueuedMessage(supabase, id)));
      expect(outcomes.filter((o) => o.status === "sent").length).toBeLessThanOrEqual(1);
      expect(outcomes.every((o) => o.status === "sent" || o.status === "blocked_not_due")).toBe(true);
      expect(getMockMessageLog().length).toBeLessThanOrEqual(1);

      // Whoever is left: at most one text in this pace interval, all others still queued.
      for (const id of ids) await releaseQueuedMessage(supabase, id);
      expect(getMockMessageLog()).toHaveLength(1);
      const { data: rows } = await supabase.from("messages").select("status").eq("campaign_id", campaign!.id);
      expect(rows!.map((r) => r.status).sort()).toEqual(["queued", "queued", "queued", "sent"]);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("an attempt with an unknown result uses up the pace interval across cron runs", async () => {
    const start = Date.parse("2026-06-15T16:03:40Z");
    vi.setSystemTime(start);
    const { data: campaign } = await supabase
      .from("campaigns")
      .insert({ org_id: await getOrgId(), name: "Unknown result", channel: "sms", status: "completed", pace_seconds: 600 })
      .select("id")
      .single();
    for (const [i, phone] of ["+18165550370", "+18165550371"].entries()) {
      const lead = await seedLead({ phone });
      const id = await seedQueuedMessage({ ...lead, toPhone: phone, scheduledFor: new Date(start - 3_600_000 + i), metadata: { sendOrigin: "automated" } });
      await supabase.from("messages").update({ campaign_id: campaign!.id }).eq("id", id);
    }
    const calls: Array<[string, number]> = [];
    vi.spyOn(MockMessagingProvider.prototype, "sendSms").mockImplementation(async function (
      this: MockMessagingProvider,
      input: SmsOutboundInput,
    ): Promise<SmsSendResult> {
      calls.push([input.to, Date.now() - start]);
      if (calls.length === 1) throw new ProviderError("synthetic timeout", "sendillo", { transportFailure: true });
      return originalMockSend.call(this, input);
    });
    const tickAt = async (seconds: number) => {
      vi.setSystemTime(start + seconds * 1000);
      return runSequenceTick(supabase, { sleep: async (ms) => { vi.setSystemTime(Date.now() + ms); } });
    };

    expect((await tickAt(0)).drainOutcomes.provider_unknown).toBe(1);
    // 10:05:00 local minus 10:03:40 is 80 seconds: far too soon.
    expect((await tickAt(80)).drainOutcomes).toEqual({ blocked_not_due: 1 });
    await tickAt(380);
    expect(calls).toEqual([["+18165550370", 0], ["+18165550371", 600_000]]);
  });

  it("defers transient provider failures without terminal-failing queued rows", async () => {
    const { propertyId, contactId } = await seedLead({
      phone: "+18165550110",
    });
    const msgId = await seedQueuedMessage({
      propertyId,
      contactId,
      toPhone: "+18165550110",
      scheduledFor: new Date(SAFE_NOW.getTime() - 60 * 60_000),
      body: "FAIL-RATE_LIMIT cron defer",
    });

    const summary = await runSequenceTick(supabase);
    expect(summary.dueMessagesSelected).toBe(1);
    expect(summary.drained).toBe(0);
    expect(summary.drainOutcomes.provider_deferred).toBe(1);

    const { data: msg } = await supabase
      .from("messages")
      .select("status, scheduled_for, failed_at, metadata")
      .eq("id", msgId)
      .single();
    expect(msg!.status).toBe("queued");
    expect(msg!.failed_at).toBeNull();
    expect(new Date(msg!.scheduled_for!).getTime()).toBeGreaterThan(
      SAFE_NOW.getTime(),
    );
    expect(msg!.metadata).toMatchObject({
      providerRetry: {
        attempts: 1,
        transient: true,
      },
    });
  });
});
