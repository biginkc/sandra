import { afterEach, describe, expect, it, vi, beforeEach } from "vitest";
import { assertNotTrainingTarget } from "@/lib/leads/training";
import { ProviderError } from "@/lib/errors/classes";

vi.mock("@/lib/leads/training", () => ({ assertNotTrainingTarget: vi.fn().mockResolvedValue(undefined) }));
const adminRpc = vi.hoisted(() => vi.fn());
const takeover = vi.hoisted(() => ({ pause: vi.fn(async (..._a: unknown[]) => ({ paused: 0 })) }));
vi.mock("@/lib/sequences/hot-lead-takeover", () => ({ pauseHotBookAppointmentOnTakeover: takeover.pause }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ rpc: adminRpc }),
}));

// Mock every side-dependency sendSmsToContact touches *before* the fresh
// automated-suppression re-check, so the test can drive the pipeline up to
// that exact boundary with a minimal, deterministic fake Supabase client.
const allowlist = vi.hoisted(() => ({ check: vi.fn() }));
vi.mock("./send-allowlist", async (importOriginal) => {
  const real = await importOriginal<typeof import("./send-allowlist")>();
  // The guard's own rules are covered in send-allowlist.test.ts (this file's fake database has
  // no test tag data). Allowed by default; a test overrides one call to simulate a refusal.
  allowlist.check.mockImplementation(async () => ({ allowed: true }));
  return { ...real, checkSendAllowed: allowlist.check };
});
vi.mock("./registry", () => ({
  getMessagingProvider: vi.fn(),
}));
vi.mock("./consent", () => ({
  getConsentState: vi.fn(),
  getConsentStateStrict: vi.fn(),
}));
vi.mock("./opt-out-phone", () => ({
  isSmsPhoneSuppressed: vi.fn(),
}));
vi.mock("./quiet-hours", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./quiet-hours")>()),
  checkQuietHours: vi.fn(),
}));
vi.mock("./campaign-send-window", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./campaign-send-window")>()),
  checkCampaignSendWindow: vi.fn(),
}));
vi.mock("./status-events", () => ({
  reconcileStoredStatusEvents: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/lib/messages/threading", () => ({
  ensureConversationIdForThread: vi.fn(),
}));

const leadPage = vi.hoisted(() => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: leadPage.createClient }));
vi.mock("@/lib/auth/memberships", () => ({
  getCallerMembershipsOrThrow: vi.fn(async () => [{ org_id: "org", role: "admin", acquisitions_enabled: false }]),
}));
vi.mock("@/lib/dnc/property-lock", () => ({ assertPropertyDncUnlocked: vi.fn(async () => ({ ok: true, data: null })) }));

import { sendSmsFromLeadStamped } from "@/app/(dashboard)/leads/send-sms-stamped";
import { loadAutomaticSender, releaseQueuedMessage, sendSmsToContact } from "./send";
import { HOSTILE_NEEDS_CONFIRM_REASON, OPTOUT_PHRASE_NEEDS_CONFIRM_REASON } from "@/lib/ai-responder/hostile";
import { getMessagingProvider } from "./registry";
import { getConsentState, getConsentStateStrict } from "./consent";
import { isSmsPhoneSuppressed } from "./opt-out-phone";
import { checkQuietHours } from "./quiet-hours";
import { checkCampaignSendWindow } from "./campaign-send-window";
import { ensureConversationIdForThread } from "@/lib/messages/threading";

const CONTACT_ID = "11111111-1111-1111-1111-111111111111";
const PROPERTY_ID = "22222222-2222-2222-2222-222222222222";

/** A thenable, infinitely-chainable fake Postgrest query builder that
 *  resolves to a fixed `{ data, error }` result regardless of which
 *  builder methods are called on the way there. */
function chain(result: { data: unknown; error: { message: string } | null }) {
  const builder: Record<string, unknown> = {
    select: () => builder,
    eq: () => builder,
    neq: () => builder,
    in: () => builder,
    gte: () => builder,
    not: () => builder,
    order: () => builder,
    limit: () => builder,
    insert: () => builder,
    update: () => builder,
    maybeSingle: () => Promise.resolve(result),
    single: () => Promise.resolve(result),
    then: (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) =>
      Promise.resolve(result).then(resolve, reject),
  };
  return builder;
}

/** Fake Supabase client whose `.from(table)` hands back the next queued
 *  chain for that table (FIFO per table) — lets a test script exactly
 *  which result each successive call to the same table should return. */
function fakeSupabase(
  queues: Record<string, Array<{ data: unknown; error: { message: string; code?: string } | null }>>,
  rpcResult: { data: unknown; error: { message: string } | null } = {
    data: [{ authorized: true, reason: null, attempt_outcome: "unknown" }],
    error: null,
  },
) {
  return {
    from: (table: string) => {
      const q = queues[table];
      if (!q || q.length === 0) {
        throw new Error(`fakeSupabase: no queued result for table "${table}"`);
      }
      return chain(q.shift()!);
    },
    rpc: vi.fn().mockResolvedValue(rpcResult),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any;
}

function fakeProvider() {
  return {
    providerId: "fake-test-provider",
    sendSms: vi.fn().mockResolvedValue({
      externalId: "ext-1",
      providerStatus: "queued",
      raw: {},
    }),
    verifyWebhookSignature: () => true,
    parseInboundWebhook: () => [],
  };
}

const CONTACT_ROW = {
  id: CONTACT_ID,
  phone_1: "+15005550006",
  phone_1_type: "mobile",
  phone_2: null,
  phone_2_type: null,
  phone_3: null,
  phone_3_type: null,
  do_not_contact: false,
  sms_opted_out: false,
};

const PROPERTY_ROW = {
  id: PROPERTY_ID,
  org_id: "33333333-3333-3333-3333-333333333333",
  state: "MO",
  outreach_dispo: null,
};

beforeEach(() => {
  takeover.pause.mockClear();
  vi.mocked(getMessagingProvider).mockReturnValue(fakeProvider());
  vi.mocked(getConsentState).mockResolvedValue("can_send_marketing");
  vi.mocked(getConsentStateStrict).mockResolvedValue({ ok: true, state: "can_send_marketing" });
  vi.mocked(isSmsPhoneSuppressed).mockResolvedValue(false);
  vi.mocked(checkQuietHours).mockReturnValue({
    ok: true,
    localTime: "10:00",
    zone: "America/Chicago",
  } as never);
  vi.mocked(checkCampaignSendWindow).mockReturnValue({
    ok: true,
    localTime: "10:00",
    zone: "America/Chicago",
  });
  vi.mocked(ensureConversationIdForThread).mockResolvedValue("conv-1");
});

describe("sendSmsToContact — fail-closed fresh-state suppression re-check", () => {
  it("automated send: fresh property reload errors → held, no provider call, typed outcome", async () => {
    const provider = fakeProvider();
    vi.mocked(getMessagingProvider).mockReturnValue(provider);

    const supabase = fakeSupabase({
      contacts: [
        { data: CONTACT_ROW, error: null }, // main pipeline lookup
        { data: { do_not_contact: false, sms_opted_out: false }, error: null }, // fresh re-check
      ],
      properties: [
        { data: PROPERTY_ROW, error: null }, // main pipeline lookup
        { data: null, error: { message: "connection reset by peer" } }, // fresh re-check — ERRORS
      ],
      messages: [
        { data: { id: "msg-1" }, error: null }, // pending insert
        { data: null, error: null }, // held-status update
      ],
    });

    const outcome = await sendSmsToContact(supabase, {
      origin: "automated",
      contactId: CONTACT_ID,
      propertyId: PROPERTY_ID,
      body: "hello",
      from: "+18165550145",
    });

    expect(provider.sendSms).not.toHaveBeenCalled();
    expect(outcome).toEqual({
      status: "blocked_fresh_state_unavailable",
      messageId: "msg-1",
      error: "connection reset by peer",
    });
  });

  it("automated send: fresh property reload returns no row (maybeSingle null, no error) → held, no provider call", async () => {
    const provider = fakeProvider();
    vi.mocked(getMessagingProvider).mockReturnValue(provider);

    const supabase = fakeSupabase({
      contacts: [
        { data: CONTACT_ROW, error: null }, // main pipeline lookup
        { data: { do_not_contact: false, sms_opted_out: false }, error: null }, // fresh re-check
      ],
      properties: [
        { data: PROPERTY_ROW, error: null }, // main pipeline lookup
        { data: null, error: null }, // fresh re-check — row gone, no error
      ],
      messages: [
        { data: { id: "msg-3" }, error: null }, // pending insert
        { data: null, error: null }, // held-status update
      ],
    });

    const outcome = await sendSmsToContact(supabase, {
      origin: "automated",
      contactId: CONTACT_ID,
      propertyId: PROPERTY_ID,
      body: "hello",
      from: "+18165550145",
    });

    expect(provider.sendSms).not.toHaveBeenCalled();
    expect(outcome).toEqual({
      status: "blocked_fresh_state_unavailable",
      messageId: "msg-3",
      error: "fresh suppression state reload: property row not found",
    });
  });

  it("automated send: fresh contact reload returns no row (maybeSingle null, no error) → held, no provider call", async () => {
    const provider = fakeProvider();
    vi.mocked(getMessagingProvider).mockReturnValue(provider);

    const supabase = fakeSupabase({
      contacts: [
        { data: CONTACT_ROW, error: null }, // main pipeline lookup
        { data: null, error: null }, // fresh re-check — row gone, no error
      ],
      properties: [
        { data: PROPERTY_ROW, error: null }, // main pipeline lookup
        { data: PROPERTY_ROW, error: null }, // fresh re-check
      ],
      messages: [
        { data: { id: "msg-4" }, error: null }, // pending insert
        { data: null, error: null }, // held-status update
      ],
    });

    const outcome = await sendSmsToContact(supabase, {
      origin: "automated",
      contactId: CONTACT_ID,
      propertyId: PROPERTY_ID,
      body: "hello",
      from: "+18165550145",
    });

    expect(provider.sendSms).not.toHaveBeenCalled();
    expect(outcome).toEqual({
      status: "blocked_fresh_state_unavailable",
      messageId: "msg-4",
      error: "fresh suppression state reload: contact row not found",
    });
  });

  it("automated send: consent read error at the early provider-path check → no provider call, blocked status", async () => {
    const provider = fakeProvider();
    vi.mocked(getMessagingProvider).mockReturnValue(provider);
    vi.mocked(getConsentStateStrict).mockResolvedValue({ ok: false, error: "consent db down" });
    const supabase = fakeSupabase({
      contacts: [{ data: CONTACT_ROW, error: null }],
      properties: [{ data: PROPERTY_ROW, error: null }],
      messages: [],
    });
    const outcome = await sendSmsToContact(supabase, {
      origin: "automated",
      contactId: CONTACT_ID,
      propertyId: PROPERTY_ID,
      body: "hello",
      from: "+18165550145",
    });
    expect(provider.sendSms).not.toHaveBeenCalled();
    expect(outcome.status).toBe("blocked_fresh_state_unavailable");
  });

  it("automated send: consent read error only in the fresh re-check → held, no provider call", async () => {
    const provider = fakeProvider();
    vi.mocked(getMessagingProvider).mockReturnValue(provider);
    vi.mocked(getConsentStateStrict)
      .mockResolvedValueOnce({ ok: true, state: "can_send_marketing" })
      .mockResolvedValueOnce({ ok: false, error: "consent db down" });
    const supabase = fakeSupabase({
      contacts: [
        { data: CONTACT_ROW, error: null },
        { data: { do_not_contact: false, sms_opted_out: false }, error: null },
      ],
      properties: [
        { data: PROPERTY_ROW, error: null },
        { data: PROPERTY_ROW, error: null },
      ],
      messages: [
        { data: { id: "msg-1" }, error: null },
        { data: null, error: null },
      ],
    });
    const outcome = await sendSmsToContact(supabase, {
      origin: "automated",
      contactId: CONTACT_ID,
      propertyId: PROPERTY_ID,
      body: "hello",
      from: "+18165550145",
    });
    expect(provider.sendSms).not.toHaveBeenCalled();
    expect(outcome).toMatchObject({ status: "blocked_fresh_state_unavailable", messageId: "msg-1" });
    expect(String((outcome as { error: string }).error)).toContain("consent db down");
  });

  it("manual send: does not run the fresh re-check at all — sends normally", async () => {
    const provider = fakeProvider();
    vi.mocked(getMessagingProvider).mockReturnValue(provider);

    const supabase = fakeSupabase({
      contacts: [{ data: CONTACT_ROW, error: null }],
      properties: [{ data: PROPERTY_ROW, error: null }],
      messages: [
        { data: { id: "msg-2" }, error: null }, // pending insert
        { data: { id: "msg-2" }, error: null }, // sent-status CAS result
      ],
      webhook_events: [{ data: [], error: null }], // status-event reconciliation
    });

    const outcome = await sendSmsToContact(supabase, {
      origin: "manual",
      contactId: CONTACT_ID,
      propertyId: PROPERTY_ID,
      body: "hello",
      from: "+18165550145",
    });

    expect(provider.sendSms).toHaveBeenCalledTimes(1);
    expect(outcome).toMatchObject({ status: "sent", messageId: "msg-2" });
    // A person's manual text is a takeover: the auto-enrolled Book appointment drip stops.
    expect(takeover.pause).toHaveBeenCalledWith(expect.objectContaining({ propertyIds: [PROPERTY_ID] }));
  });

  const sentScript = () => ({
    contacts: [{ data: CONTACT_ROW, error: null }],
    properties: [{ data: PROPERTY_ROW, error: null }],
    messages: [
      { data: { id: "msg-2" }, error: null },
      { data: { id: "msg-2" }, error: null },
    ],
    webhook_events: [{ data: [], error: null }],
  });

  it("takeover audit: the person is the actor when the caller passes one, else the system", async () => {
    vi.mocked(getMessagingProvider).mockReturnValue(fakeProvider());
    await sendSmsToContact(fakeSupabase(sentScript()), { origin: "manual", contactId: CONTACT_ID, propertyId: PROPERTY_ID, body: "hello", from: "+18165550145", takeoverActorId: "user-7" });
    expect(takeover.pause).toHaveBeenLastCalledWith({ propertyIds: [PROPERTY_ID], actor: { actorType: "user", actorId: "user-7" } });
    await sendSmsToContact(fakeSupabase(sentScript()), { origin: "manual", contactId: CONTACT_ID, propertyId: PROPERTY_ID, body: "hello", from: "+18165550145" });
    expect(takeover.pause).toHaveBeenLastCalledWith({ propertyIds: [PROPERTY_ID], actor: { actorType: "system" } });
  });

  it("a scheduled seller appointment reminder is not a takeover", async () => {
    vi.mocked(getMessagingProvider).mockReturnValue(fakeProvider());
    const outcome = await sendSmsToContact(fakeSupabase(sentScript()), {
      origin: "manual", contactId: CONTACT_ID, propertyId: PROPERTY_ID, body: "hello", from: "+18165550145",
      metadata: { kind: "seller_appointment_reminder", reminderId: "r1", taskId: "t1" },
    });
    expect(outcome).toMatchObject({ status: "sent" });
    expect(takeover.pause).not.toHaveBeenCalled();
  });

  it("an automated send never pauses the Book appointment drip", async () => {
    vi.mocked(getMessagingProvider).mockReturnValue(fakeProvider());
    const script = sentScript();
    const outcome = await sendSmsToContact(fakeSupabase({
      ...script,
      contacts: [...script.contacts, { data: { do_not_contact: false, sms_opted_out: false }, error: null }],
      properties: [...script.properties, { data: PROPERTY_ROW, error: null }],
    }), {
      origin: "automated", contactId: CONTACT_ID, propertyId: PROPERTY_ID, body: "hello", from: "+18165550145",
    });
    expect(outcome).toMatchObject({ status: "sent" });
    expect(takeover.pause).not.toHaveBeenCalled();
  });
});

describe("sendSmsToContact — beforeProviderSubmit fence", () => {
  function scripted() {
    const provider = fakeProvider();
    vi.mocked(getMessagingProvider).mockReturnValue(provider);
    const base = fakeSupabase({
      contacts: [
        { data: CONTACT_ROW, error: null },
        { data: { do_not_contact: false, sms_opted_out: false }, error: null }, // fresh re-check
      ],
      properties: [
        { data: PROPERTY_ROW, error: null },
        { data: PROPERTY_ROW, error: null }, // fresh re-check
      ],
      messages: [
        { data: { id: "msg-f" }, error: null }, // pending insert
        { data: { id: "msg-f" }, error: null }, // sent CAS / abort update
      ],
      webhook_events: [{ data: [], error: null }],
    });
    const updates: Array<Record<string, unknown>> = [];
    const realFrom = base.from;
    base.from = (table: string) => {
      const builder = realFrom(table);
      const realUpdate = builder.update;
      builder.update = (value: Record<string, unknown>) => {
        if (table === "messages") updates.push(value);
        return realUpdate(value);
      };
      return builder;
    };
    return { provider, supabase: base, updates };
  }
  const aiInput = {
    origin: "automated" as const,
    contactId: CONTACT_ID,
    propertyId: PROPERTY_ID,
    body: "hello",
    from: "+18165550145",
    metadata: { generated_by: "ai_responder_v1", inbound_message_id: "inbound-1" },
  };

  it("a refusing hook means NO provider call: the pending row is failed and only its uniqueness-bearing inbound key is retired (generated_by stays)", async () => {
    const { provider, supabase, updates } = scripted();
    const hook = vi.fn().mockResolvedValue(false);
    const outcome = await sendSmsToContact(supabase, { ...aiInput, beforeProviderSubmit: hook });
    expect(hook).toHaveBeenCalledTimes(1);
    // The hook is told which pending row is this attempt's own (not a competitor).
    expect(hook).toHaveBeenCalledWith({ messageId: "msg-f" });
    expect(provider.sendSms).not.toHaveBeenCalled();
    expect(outcome).toEqual({ status: "blocked_before_provider", messageId: "msg-f", retired: true });
    expect(updates[0]).toMatchObject({
      status: "failed",
      error_message: "aborted_before_provider",
      metadata: expect.objectContaining({
        generated_by: "ai_responder_v1",
        aborted_inbound_message_id: "inbound-1",
        abortedBeforeProvider: true,
      }),
    });
    // The key idx_messages_ai_responder_inbound_unique matches on is gone.
    expect(updates[0]!.metadata).not.toHaveProperty("inbound_message_id");
  });

  it("the retirement write is verified: a failed or zero-row update is retried (bounded) and then reported unconfirmed", async () => {
    const provider = fakeProvider();
    vi.mocked(getMessagingProvider).mockReturnValue(provider);
    const supabase = fakeSupabase({
      contacts: [
        { data: CONTACT_ROW, error: null },
        { data: { do_not_contact: false, sms_opted_out: false }, error: null },
      ],
      properties: [
        { data: PROPERTY_ROW, error: null },
        { data: PROPERTY_ROW, error: null },
      ],
      messages: [
        { data: { id: "msg-f" }, error: null }, // pending insert
        { data: null, error: { message: "update boom" } }, // attempt 1: error
        { data: null, error: null }, // attempt 2: zero rows affected
        { data: null, error: null }, // attempt 3: zero rows affected
      ],
      webhook_events: [{ data: [], error: null }],
    });
    const outcome = await sendSmsToContact(supabase, {
      ...aiInput,
      beforeProviderSubmit: vi.fn().mockResolvedValue(false),
    });
    expect(provider.sendSms).not.toHaveBeenCalled();
    expect(outcome).toEqual({ status: "blocked_before_provider", messageId: "msg-f", retired: false });
  });

  it("a retirement that fails once and then lands is confirmed", async () => {
    const provider = fakeProvider();
    vi.mocked(getMessagingProvider).mockReturnValue(provider);
    const supabase = fakeSupabase({
      contacts: [
        { data: CONTACT_ROW, error: null },
        { data: { do_not_contact: false, sms_opted_out: false }, error: null },
      ],
      properties: [
        { data: PROPERTY_ROW, error: null },
        { data: PROPERTY_ROW, error: null },
      ],
      messages: [
        { data: { id: "msg-f" }, error: null },
        { data: null, error: { message: "update boom" } },
        { data: { id: "msg-f" }, error: null },
      ],
      webhook_events: [{ data: [], error: null }],
    });
    const outcome = await sendSmsToContact(supabase, {
      ...aiInput,
      beforeProviderSubmit: vi.fn().mockResolvedValue(false),
    });
    expect(outcome).toEqual({ status: "blocked_before_provider", messageId: "msg-f", retired: true });
  });

  it("§5.4: a confirmed non-owned refusal is terminal (refusal flag), never reaches the hook or the provider", async () => {
    const { provider, supabase, updates } = scripted();
    allowlist.check.mockResolvedValueOnce({ allowed: false, why: "refused_non_owned" });
    const hook = vi.fn().mockResolvedValue(true);
    const outcome = await sendSmsToContact(supabase, { ...aiInput, beforeProviderSubmit: hook });
    expect(hook).not.toHaveBeenCalled();
    expect(provider.sendSms).not.toHaveBeenCalled();
    expect(outcome).toEqual({ status: "blocked_before_provider", messageId: "msg-f", retired: true, refusal: "test_send_refused" });
    expect(updates[0]).toMatchObject({ status: "failed" });
  });

  it("§5.4: an unreadable test tag is a transient read failure (blocked_fresh_state_unavailable), never a refusal", async () => {
    const { provider, supabase } = scripted();
    allowlist.check.mockResolvedValueOnce({ allowed: false, why: "taint_lookup_failed" });
    const outcome = await sendSmsToContact(supabase, { ...aiInput, beforeProviderSubmit: vi.fn().mockResolvedValue(true) });
    expect(provider.sendSms).not.toHaveBeenCalled();
    expect(outcome).toEqual({ status: "blocked_fresh_state_unavailable", messageId: "msg-f", error: "test_tag_unreadable" });
  });

  it.each(["automated", "manual"] as const)("§5.4: a %s (drip / bulk / rep) send with an unreadable test tag gets the same retryable status", async (origin) => {
    const { provider, supabase } = scripted();
    allowlist.check.mockResolvedValueOnce({ allowed: false, why: "taint_lookup_failed" });
    const outcome = await sendSmsToContact(supabase, { origin, contactId: CONTACT_ID, propertyId: PROPERTY_ID, body: "hello", from: "+18165550145" });
    expect(provider.sendSms).not.toHaveBeenCalled();
    expect(outcome).toMatchObject({ status: "blocked_fresh_state_unavailable", error: "test_tag_unreadable" });
  });

  it("a hook that throws is a refusal", async () => {
    const { provider, supabase } = scripted();
    const outcome = await sendSmsToContact(supabase, {
      ...aiInput,
      beforeProviderSubmit: async () => {
        throw new Error("renew boom");
      },
    });
    expect(provider.sendSms).not.toHaveBeenCalled();
    expect(outcome).toMatchObject({ status: "blocked_before_provider", retired: true });
  });

  it("runs after every preflight check and immediately before the provider; true lets the send proceed", async () => {
    const { provider, supabase } = scripted();
    const order: string[] = [];
    vi.mocked(isSmsPhoneSuppressed).mockImplementation(async () => {
      order.push("suppression");
      return false;
    });
    provider.sendSms.mockImplementation(async () => {
      order.push("provider");
      return { externalId: "ext-1", providerStatus: "queued", raw: {} };
    });
    const outcome = await sendSmsToContact(supabase, {
      ...aiInput,
      beforeProviderSubmit: async () => {
        order.push("fence");
        return true;
      },
    });
    expect(order).toEqual(["suppression", "fence", "provider"]);
    expect(outcome).toMatchObject({ status: "sent", messageId: "msg-f" });
  });
});

describe("releaseQueuedMessage — claimed payload", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("rejects an explicitly marked anonymous opener before any database or provider write", async () => {
    const provider = fakeProvider();
    vi.mocked(getMessagingProvider).mockReturnValue(provider);
    const supabase = fakeSupabase({});

    const outcome = await sendSmsToContact(supabase, {
      origin: "automated",
      contactId: CONTACT_ID,
      propertyId: PROPERTY_ID,
      body: "Hi there, would you consider a cash offer?",
      requiresOpeningIdentity: true,
    });

    expect(outcome).toEqual({
      status: "db_error",
      error: 'Opening SMS must identify the sender as "Mel with BMH".',
    });
    expect(provider.sendSms).not.toHaveBeenCalled();
    // Nothing was sent, so nothing was taken over.
    expect(takeover.pause).not.toHaveBeenCalled();
  });

  it("checks the BMH phone pair before an unmarked first send", async () => {
    const provider = {
      ...fakeProvider(),
      providerId: "sendillo",
      getDefaultFromNumber: () => "+18165550145",
    };
    vi.mocked(getMessagingProvider).mockReturnValue(provider);
    vi.stubEnv("SENDILLO_ORG_ID", PROPERTY_ROW.org_id);
    const supabase = fakeSupabase({
      contacts: [{ data: CONTACT_ROW, error: null }],
      properties: [{ data: PROPERTY_ROW, error: null }],
      messages: [
        { data: [], error: null }, // sticky sender lookup
        { data: [], error: null }, // delivered outbound evidence
        { data: [], error: null }, // inbound conversation evidence
      ],
    });

    const outcome = await sendSmsToContact(supabase, {
      origin: "manual",
      contactId: CONTACT_ID,
      propertyId: PROPERTY_ID,
      body: "Hi there, would you consider a cash offer?",
    });

    expect(outcome).toEqual({
      status: "db_error",
      error: 'Opening SMS must identify the sender as "Mel with BMH".',
    });
    expect(provider.sendSms).not.toHaveBeenCalled();
  });

  it("enforces the fixed BMH organization even when the provider id changes", async () => {
    const provider = fakeProvider();
    vi.mocked(getMessagingProvider).mockReturnValue(provider);
    const fixedBmhProperty = {
      ...PROPERTY_ROW,
      org_id: "00000000-0000-0000-0000-000000000bbb",
    };
    const supabase = fakeSupabase({
      contacts: [{ data: CONTACT_ROW, error: null }],
      properties: [{ data: fixedBmhProperty, error: null }],
      messages: [
        { data: [], error: null },
        { data: [], error: null },
      ],
    });

    const outcome = await sendSmsToContact(supabase, {
      origin: "manual",
      contactId: CONTACT_ID,
      propertyId: PROPERTY_ID,
      body: "Would you consider a cash offer?",
      from: "+18165550145",
    });

    expect(outcome).toEqual({
      status: "db_error",
      error: 'Opening SMS must identify the sender as "Mel with BMH".',
    });
    expect(provider.sendSms).not.toHaveBeenCalled();
  });

  it.each([
    ["delivered outbound", [{ id: "outbound-1" }], []],
    ["inbound reply", [], [{ id: "inbound-1" }]],
  ])("allows an anonymous follow-up when history has %s", async (_label, outbound, inbound) => {
    const provider = {
      ...fakeProvider(),
      providerId: "sendillo",
    };
    vi.mocked(getMessagingProvider).mockReturnValue(provider);
    vi.stubEnv("SENDILLO_ORG_ID", PROPERTY_ROW.org_id);
    const supabase = fakeSupabase({
      contacts: [{ data: CONTACT_ROW, error: null }],
      properties: [{ data: PROPERTY_ROW, error: null }],
      messages: [
        { data: outbound, error: null },
        { data: inbound, error: null },
        { data: { id: "message-follow-up" }, error: null },
        { data: { id: "message-follow-up" }, error: null },
      ],
    });

    const outcome = await sendSmsToContact(supabase, {
      origin: "manual",
      contactId: CONTACT_ID,
      propertyId: PROPERTY_ID,
      body: "Just checking whether you had a chance to consider it.",
      from: "+18165550145",
    });

    expect(outcome).toMatchObject({ status: "sent", messageId: "message-follow-up" });
    expect(provider.sendSms).toHaveBeenCalledTimes(1);
  });

  it("fails closed when opening history cannot be read", async () => {
    const provider = {
      ...fakeProvider(),
      providerId: "sendillo",
    };
    vi.mocked(getMessagingProvider).mockReturnValue(provider);
    vi.stubEnv("SENDILLO_ORG_ID", PROPERTY_ROW.org_id);
    const supabase = fakeSupabase({
      contacts: [{ data: CONTACT_ROW, error: null }],
      properties: [{ data: PROPERTY_ROW, error: null }],
      messages: [
        { data: null, error: { message: "history unavailable" } },
        { data: [], error: null },
      ],
    });

    const outcome = await sendSmsToContact(supabase, {
      origin: "manual",
      contactId: CONTACT_ID,
      propertyId: PROPERTY_ID,
      body: "Would you consider a cash offer?",
      from: "+18165550145",
    });

    expect(outcome).toEqual({
      status: "db_error",
      error: "opening history lookup failed: history unavailable",
    });
    expect(provider.sendSms).not.toHaveBeenCalled();
  });

  it("rejects an anonymous legacy queued opener without metadata", async () => {
    const provider = {
      ...fakeProvider(),
      providerId: "sendillo",
    };
    vi.mocked(getMessagingProvider).mockReturnValue(provider);
    vi.stubEnv("SENDILLO_ORG_ID", PROPERTY_ROW.org_id);
    const supabase = fakeSupabase({
      messages: [
        {
          data: {
            id: "legacy-queued-opener",
            status: "queued",
            provider: "sendillo",
            org_id: PROPERTY_ROW.org_id,
            campaign_id: null,
            contact_id: CONTACT_ID,
            property_id: PROPERTY_ID,
            body: "Would you consider a cash offer?",
            from_address: "+18165550145",
            to_address: CONTACT_ROW.phone_1,
            scheduled_for: null,
            metadata: { sendOrigin: "automated" },
          },
          error: null,
        },
        { data: [], error: null },
        { data: [], error: null },
        { data: null, error: null },
      ],
    });

    const outcome = await releaseQueuedMessage(supabase, "legacy-queued-opener");

    expect(outcome).toEqual({
      status: "db_error",
      messageId: "legacy-queued-opener",
      error: 'Opening SMS must identify the sender as "Mel with BMH".',
    });
    expect(provider.sendSms).not.toHaveBeenCalled();
  });

  it("rejects an anonymous first opener before queueing", async () => {
    const provider = {
      ...fakeProvider(),
      providerId: "sendillo",
    };
    vi.mocked(getMessagingProvider).mockReturnValue(provider);
    vi.stubEnv("SENDILLO_ORG_ID", PROPERTY_ROW.org_id);
    const supabase = fakeSupabase({
      contacts: [{ data: CONTACT_ROW, error: null }],
      properties: [{ data: PROPERTY_ROW, error: null }],
      messages: [
        { data: [], error: null },
        { data: [], error: null },
      ],
    });

    const outcome = await sendSmsToContact(supabase, {
      origin: "manual",
      contactId: CONTACT_ID,
      propertyId: PROPERTY_ID,
      body: "Would you consider a cash offer?",
      from: "+18165550145",
      queueOnly: true,
    });

    expect(outcome).toEqual({
      status: "db_error",
      error: 'Opening SMS must identify the sender as "Mel with BMH".',
    });
    expect(provider.sendSms).not.toHaveBeenCalled();
  });

  it("sends the body returned by the queued→pending claim", async () => {
    const provider = fakeProvider();
    vi.mocked(getMessagingProvider).mockReturnValue(provider);
    const firstBody = "Hi there, Mel with BMH here. Previous opener.";
    const claimedBody = "Hi there, Mel with BMH here. Current opener.";
    const supabase = fakeSupabase({
      messages: [
        {
          data: {
            id: "queued-1",
            status: "queued",
            provider: provider.providerId,
            org_id: PROPERTY_ROW.org_id,
            campaign_id: null,
            contact_id: CONTACT_ID,
            property_id: PROPERTY_ID,
            body: firstBody,
            from_address: "+18165550145",
            to_address: CONTACT_ROW.phone_1,
            scheduled_for: null,
            metadata: { sendOrigin: "manual", openingIdentityRequired: true },
          },
          error: null,
        },
        { data: { id: "queued-1", body: claimedBody }, error: null },
        { data: { id: "queued-1" }, error: null },
        // takeover hook's read-back of the released row
        { data: { property_id: PROPERTY_ID, metadata: { sendOrigin: "manual" } }, error: null },
      ],
      contacts: [{ data: CONTACT_ROW, error: null }],
      properties: [{ data: PROPERTY_ROW, error: null }],
    });

    const outcome = await releaseQueuedMessage(supabase, "queued-1");

    expect(outcome).toMatchObject({ status: "sent", messageId: "queued-1" });
    expect(provider.sendSms).toHaveBeenCalledWith({
      to: CONTACT_ROW.phone_1,
      body: claimedBody,
      from: "+18165550145",
    });
    // A person's queued text finally going out is a takeover: the Book appointment drip stops.
    expect(takeover.pause).toHaveBeenCalledWith(expect.objectContaining({ propertyIds: [PROPERTY_ID] }));
  });

  it("§5.4: a queued row whose test tag cannot be read goes back in the queue (later), never failed or sent", async () => {
    const provider = fakeProvider();
    vi.mocked(getMessagingProvider).mockReturnValue(provider);
    const supabase = fakeSupabase({
      messages: [
        {
          data: {
            id: "queued-t", status: "queued", provider: provider.providerId, org_id: PROPERTY_ROW.org_id, campaign_id: null,
            contact_id: CONTACT_ID, property_id: PROPERTY_ID, body: "Hi there, Mel with BMH here.", from_address: "+18165550145",
            to_address: CONTACT_ROW.phone_1, scheduled_for: null, metadata: { sendOrigin: "manual", openingIdentityRequired: true },
          },
          error: null,
        },
        { data: { id: "queued-t", body: "Hi there, Mel with BMH here." }, error: null },
        { data: { id: "queued-t" }, error: null },
      ],
      contacts: [{ data: CONTACT_ROW, error: null }],
      properties: [{ data: PROPERTY_ROW, error: null }],
    });
    const updates: Array<Record<string, unknown>> = [];
    const realFrom = supabase.from;
    supabase.from = (table: string) => {
      const builder = realFrom(table);
      const realUpdate = builder.update;
      builder.update = (value: Record<string, unknown>) => {
        if (table === "messages") updates.push(value);
        return realUpdate(value);
      };
      return builder;
    };
    allowlist.check.mockResolvedValueOnce({ allowed: false, why: "taint_lookup_failed" });
    const before = Date.now();
    const outcome = await releaseQueuedMessage(supabase, "queued-t");
    expect(provider.sendSms).not.toHaveBeenCalled();
    expect(outcome).toEqual({ status: "blocked_fresh_state_unavailable", messageId: "queued-t", error: "test_tag_unreadable" });
    const requeue = updates.at(-1)!;
    expect(requeue).toMatchObject({ status: "queued" });
    expect(Date.parse(String(requeue.scheduled_for))).toBeGreaterThan(before);
    expect(updates.some((u) => u.status === "failed")).toBe(false);
  });

  it("§5.4: a queued row refused as non-owned is failed (terminal refusal flag)", async () => {
    const provider = fakeProvider();
    vi.mocked(getMessagingProvider).mockReturnValue(provider);
    const supabase = fakeSupabase({
      messages: [
        {
          data: {
            id: "queued-r", status: "queued", provider: provider.providerId, org_id: PROPERTY_ROW.org_id, campaign_id: null,
            contact_id: CONTACT_ID, property_id: PROPERTY_ID, body: "Hi there, Mel with BMH here.", from_address: "+18165550145",
            to_address: CONTACT_ROW.phone_1, scheduled_for: null, metadata: { sendOrigin: "manual", openingIdentityRequired: true },
          },
          error: null,
        },
        { data: { id: "queued-r", body: "Hi there, Mel with BMH here." }, error: null },
        { data: { id: "queued-r" }, error: null },
      ],
      contacts: [{ data: CONTACT_ROW, error: null }],
      properties: [{ data: PROPERTY_ROW, error: null }],
    });
    allowlist.check.mockResolvedValueOnce({ allowed: false, why: "refused_non_owned" });
    const outcome = await releaseQueuedMessage(supabase, "queued-r");
    expect(provider.sendSms).not.toHaveBeenCalled();
    expect(outcome).toEqual({ status: "blocked_before_provider", messageId: "queued-r", retired: true, refusal: "test_send_refused" });
  });

  it("a released AUTOMATED queue row is not a takeover", async () => {
    const provider = fakeProvider();
    vi.mocked(getMessagingProvider).mockReturnValue(provider);
    const supabase = fakeSupabase({
      messages: [
        {
          data: {
            id: "queued-9", status: "queued", provider: provider.providerId, org_id: PROPERTY_ROW.org_id, campaign_id: null,
            contact_id: CONTACT_ID, property_id: PROPERTY_ID, body: "Hi there, Mel with BMH here.", from_address: "+18165550145",
            to_address: CONTACT_ROW.phone_1, scheduled_for: null, metadata: { sendOrigin: "automated", openingIdentityRequired: true },
          },
          error: null,
        },
        { data: { id: "queued-9", body: "Hi there, Mel with BMH here." }, error: null },
        { data: { id: "queued-9" }, error: null },
        { data: { property_id: PROPERTY_ID, metadata: { sendOrigin: "automated" } }, error: null },
      ],
      contacts: [{ data: CONTACT_ROW, error: null }, { data: { do_not_contact: false, sms_opted_out: false }, error: null }],
      properties: [{ data: PROPERTY_ROW, error: null }, { data: PROPERTY_ROW, error: null }],
    });
    const outcome = await releaseQueuedMessage(supabase, "queued-9");
    expect(outcome).toMatchObject({ status: "sent" });
    expect(takeover.pause).not.toHaveBeenCalled();
  });

  it("rejects a claimed opener that loses its identity before provider dispatch", async () => {
    const provider = fakeProvider();
    vi.mocked(getMessagingProvider).mockReturnValue(provider);
    const supabase = fakeSupabase({
      messages: [
        {
          data: {
            id: "queued-2",
            status: "queued",
            provider: provider.providerId,
            org_id: PROPERTY_ROW.org_id,
            campaign_id: null,
            contact_id: CONTACT_ID,
            property_id: PROPERTY_ID,
            body: "Hi there, Mel with BMH here. Previous opener.",
            from_address: "+18165550145",
            to_address: CONTACT_ROW.phone_1,
            scheduled_for: null,
            metadata: { sendOrigin: "manual", openingIdentityRequired: true },
          },
          error: null,
        },
        { data: { id: "queued-2", body: "Anonymous edited opener." }, error: null },
        { data: { id: "queued-2" }, error: null },
      ],
      contacts: [{ data: CONTACT_ROW, error: null }],
      properties: [{ data: PROPERTY_ROW, error: null }],
    });

    const outcome = await releaseQueuedMessage(supabase, "queued-2");

    expect(outcome).toMatchObject({ status: "db_error", messageId: "queued-2" });
    expect(outcome).toHaveProperty("error", 'Opening SMS must identify the sender as "Mel with BMH".');
    expect(provider.sendSms).not.toHaveBeenCalled();
  });

  it("rechecks a claimed anonymous body when a direct queue edit races the claim", async () => {
    const provider = {
      ...fakeProvider(),
      providerId: "sendillo",
    };
    vi.mocked(getMessagingProvider).mockReturnValue(provider);
    vi.stubEnv("SENDILLO_ORG_ID", PROPERTY_ROW.org_id);
    const supabase = fakeSupabase({
      messages: [
        {
          data: {
            id: "queued-race",
            status: "queued",
            provider: "sendillo",
            org_id: PROPERTY_ROW.org_id,
            campaign_id: null,
            contact_id: CONTACT_ID,
            property_id: PROPERTY_ID,
            body: "Hi, Mel with BMH here. Previous opener.",
            from_address: "+18165550145",
            to_address: CONTACT_ROW.phone_1,
            scheduled_for: null,
            metadata: { sendOrigin: "manual" },
          },
          error: null,
        },
        { data: { id: "queued-race", body: "Anonymous edited opener." }, error: null },
        { data: [], error: null },
        { data: [], error: null },
        { data: null, error: null },
      ],
      contacts: [{ data: CONTACT_ROW, error: null }],
      properties: [{ data: PROPERTY_ROW, error: null }],
    });

    const outcome = await releaseQueuedMessage(supabase, "queued-race");

    expect(outcome).toEqual({
      status: "db_error",
      messageId: "queued-race",
      error: 'Opening SMS must identify the sender as "Mel with BMH".',
    });
    expect(provider.sendSms).not.toHaveBeenCalled();
  });
});

describe("sendSmsToContact — Sendillo organization scope", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  function sendilloProvider() {
    return { ...fakeProvider(), providerId: "sendillo" };
  }

  function setupSendilloPreflight() {
    return fakeSupabase({
      contacts: [{ data: CONTACT_ROW, error: null }],
      properties: [{ data: PROPERTY_ROW, error: null }],
    });
  }

  it("blocks a Sendillo dispatch for a property in another organization before inserting or calling the provider", async () => {
    const provider = sendilloProvider();
    vi.mocked(getMessagingProvider).mockReturnValue(provider);
    vi.stubEnv("SENDILLO_ORG_ID", "different-org");

    const outcome = await sendSmsToContact(setupSendilloPreflight(), {
      origin: "manual",
      contactId: CONTACT_ID,
      propertyId: PROPERTY_ID,
      body: "hello",
      from: "+18165550145",
    });

    expect(outcome).toEqual({
      status: "db_error",
      error: "Sendillo texting is not available for this organization.",
    });
    expect(provider.sendSms).not.toHaveBeenCalled();
  });

  it("blocks a Sendillo dispatch when tenant scope configuration is missing", async () => {
    const provider = sendilloProvider();
    vi.mocked(getMessagingProvider).mockReturnValue(provider);
    vi.stubEnv("SENDILLO_ORG_ID", "");

    const outcome = await sendSmsToContact(setupSendilloPreflight(), {
      origin: "manual",
      contactId: CONTACT_ID,
      propertyId: PROPERTY_ID,
      body: "hello",
      from: "+18165550145",
    });

    expect(outcome).toEqual({
      status: "db_error",
      error: "Sendillo texting organization scope is not configured. Set SENDILLO_ORG_ID before assigning numbers.",
    });
    expect(provider.sendSms).not.toHaveBeenCalled();
  });

  it("blocks a keyed replay from another organization before reading or revealing its ledger row", async () => {
    const provider = sendilloProvider();
    vi.mocked(getMessagingProvider).mockReturnValue(provider);
    vi.stubEnv("MESSAGING_PROVIDER", "sendillo");
    vi.stubEnv("SENDILLO_ORG_ID", "configured-org");

    const supabase = fakeSupabase({
      properties: [{ data: { ...PROPERTY_ROW, org_id: "other-org" }, error: null }],
      messages: [{ data: { id: "must-not-be-read" }, error: null }],
    });
    const outcome = await sendSmsToContact(supabase, {
      origin: "manual",
      contactId: CONTACT_ID,
      propertyId: PROPERTY_ID,
      body: "hello",
      idempotencyKey: "11111111-1111-4111-8111-111111111111",
    });

    expect(outcome).toEqual({
      status: "db_error",
      error: "Sendillo texting is not available for this organization.",
    });
    expect(provider.sendSms).not.toHaveBeenCalled();
  });
});

describe("sendSmsToContact — rep SMS idempotency replay", () => {
  const idempotencyKey = "11111111-1111-4111-8111-111111111111";
  const existing = (overrides: Record<string, unknown> = {}) => ({
    id: "message-existing",
    org_id: PROPERTY_ROW.org_id,
    property_id: PROPERTY_ID,
    contact_id: CONTACT_ID,
    body: "hello",
    status: "sent",
    external_id: "provider-existing",
    error_message: null,
    from_address: "+18165550145",
    to_address: CONTACT_ROW.phone_1,
    metadata: null,
    ...overrides,
  });

  it("replays a completed submission without calling the provider again", async () => {
    const provider = fakeProvider();
    vi.mocked(getMessagingProvider).mockReturnValue(provider);
    const supabase = fakeSupabase({
      contacts: [{ data: CONTACT_ROW, error: null }],
      properties: [{ data: PROPERTY_ROW, error: null }],
      messages: [{ data: existing(), error: null }],
    });

    const outcome = await sendSmsToContact(supabase, {
      origin: "manual",
      contactId: CONTACT_ID,
      propertyId: PROPERTY_ID,
      body: "hello",
      from: "+18165550145",
      idempotencyKey,
    });

    expect(outcome).toEqual({ status: "sent", messageId: "message-existing", externalId: "provider-existing" });
    expect(provider.sendSms).not.toHaveBeenCalled();
  });

  it("replays a completed submission even when provider configuration is unavailable on reload", async () => {
    vi.mocked(getMessagingProvider).mockClear();
    vi.mocked(getMessagingProvider).mockImplementation(() => null);
    const supabase = fakeSupabase({
      properties: [{ data: PROPERTY_ROW, error: null }],
      messages: [{ data: existing(), error: null }],
    });

    const outcome = await sendSmsToContact(supabase, {
      origin: "manual",
      contactId: CONTACT_ID,
      propertyId: PROPERTY_ID,
      body: "hello",
      from: "+18165550145",
      idempotencyKey,
    });

    expect(outcome).toEqual({ status: "sent", messageId: "message-existing", externalId: "provider-existing" });
    expect(getMessagingProvider).not.toHaveBeenCalled();
  });

  it("holds a pending submission as provider_unknown rather than issuing a duplicate request", async () => {
    const provider = fakeProvider();
    vi.mocked(getMessagingProvider).mockReturnValue(provider);
    const supabase = fakeSupabase({
      contacts: [{ data: CONTACT_ROW, error: null }],
      properties: [{ data: PROPERTY_ROW, error: null }],
      messages: [{ data: existing({ status: "pending", external_id: null }), error: null }],
    });

    const outcome = await sendSmsToContact(supabase, {
      origin: "manual",
      contactId: CONTACT_ID,
      propertyId: PROPERTY_ID,
      body: "hello",
      from: "+18165550145",
      idempotencyKey,
    });

    expect(outcome).toEqual({
      status: "provider_unknown",
      messageId: "message-existing",
      error: "A previous SMS request is still being reconciled.",
    });
    expect(provider.sendSms).not.toHaveBeenCalled();
  });

  it("rejects a replay with a changed body before any provider call", async () => {
    const provider = fakeProvider();
    vi.mocked(getMessagingProvider).mockReturnValue(provider);
    const supabase = fakeSupabase({
      contacts: [{ data: CONTACT_ROW, error: null }],
      properties: [{ data: PROPERTY_ROW, error: null }],
      messages: [{ data: existing(), error: null }],
    });

    const outcome = await sendSmsToContact(supabase, {
      origin: "manual",
      contactId: CONTACT_ID,
      propertyId: PROPERTY_ID,
      body: "edited after response loss",
      from: "+18165550145",
      idempotencyKey,
    });

    expect(outcome).toEqual({
      status: "db_error",
      error: "SMS idempotency key was already used for a different message body. Start a new message before sending.",
    });
    expect(provider.sendSms).not.toHaveBeenCalled();
  });

  it("wins an insert race by replaying the winner instead of sending twice", async () => {
    const provider = fakeProvider();
    vi.mocked(getMessagingProvider).mockReturnValue(provider);
    const supabase = fakeSupabase({
      contacts: [{ data: CONTACT_ROW, error: null }],
      properties: [{ data: PROPERTY_ROW, error: null }],
      messages: [
        { data: null, error: null },
        { data: null, error: { message: "duplicate key", code: "23505" } },
        { data: existing(), error: null },
        { data: null, error: null },
      ],
    });

    const outcome = await sendSmsToContact(supabase, {
      origin: "manual",
      contactId: CONTACT_ID,
      propertyId: PROPERTY_ID,
      body: "hello",
      from: "+18165550145",
      idempotencyKey,
    });

    expect(outcome).toEqual({ status: "sent", messageId: "message-existing", externalId: "provider-existing" });
    expect(provider.sendSms).not.toHaveBeenCalled();
  });
});

describe("sendSmsToContact — ambiguous Sendillo outcomes", () => {
  beforeEach(() => {
    vi.stubEnv("SENDILLO_ORG_ID", PROPERTY_ROW.org_id);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each([
    ["transport", { transportFailure: true }],
    ["timeout", { isAbort: true }],
    ["server error", { status: 503, ambiguousDelivery: true }],
    ["accepted without id", { acceptedWithoutId: true }],
  ])("returns provider_unknown and does not expose a retry for %s", async (_label, details) => {
    const provider = fakeProvider();
    provider.providerId = "sendillo";
    provider.sendSms.mockRejectedValueOnce(
      new ProviderError("Sendillo delivery state is unknown", "sendillo", details),
    );
    vi.mocked(getMessagingProvider).mockReturnValue(provider);

    const supabase = fakeSupabase({
      contacts: [{ data: CONTACT_ROW, error: null }],
      properties: [{ data: PROPERTY_ROW, error: null }],
      messages: [
        { data: { id: "msg-unknown" }, error: null },
        { data: null, error: null },
      ],
    });

    const outcome = await sendSmsToContact(supabase, {
      origin: "manual",
      contactId: CONTACT_ID,
      propertyId: PROPERTY_ID,
      body: "Hi, Mel with BMH here.",
      from: "+18165550145",
    });

    expect(outcome).toEqual({
      status: "provider_unknown",
      messageId: "msg-unknown",
      error: "Sendillo delivery state is unknown",
    });
    expect(provider.sendSms).toHaveBeenCalledTimes(1);
  });

  it("keeps a preflight notSent rejection retryable", async () => {
    const provider = fakeProvider();
    provider.providerId = "sendillo";
    provider.sendSms.mockRejectedValueOnce(
      new ProviderError("Sendillo sender is missing", "sendillo", { notSent: true }),
    );
    vi.mocked(getMessagingProvider).mockReturnValue(provider);

    const supabase = fakeSupabase({
      contacts: [{ data: CONTACT_ROW, error: null }],
      properties: [{ data: PROPERTY_ROW, error: null }],
      messages: [
        { data: { id: "msg-failed" }, error: null },
        { data: null, error: null },
      ],
    });

    const outcome = await sendSmsToContact(supabase, {
      origin: "manual",
      contactId: CONTACT_ID,
      propertyId: PROPERTY_ID,
      body: "Hi, Mel with BMH here.",
      from: "+18165550145",
    });

    expect(outcome).toEqual({
      status: "provider_failed",
      messageId: "msg-failed",
      error: "Sendillo sender is missing",
    });
  });
});

describe("sendSmsToContact — service-owned rep SMS retry fence", () => {
  const receipt = (claimGeneration: number) => ({
    receiptId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    claimToken: claimGeneration === 1
      ? "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
      : "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    claimGeneration,
    orgId: PROPERTY_ROW.org_id,
  });

  it("records a proven pre-provider authorization failure, then permits the owner-fenced next generation", async () => {
    const provider = fakeProvider();
    vi.mocked(getMessagingProvider).mockReturnValue(provider);
    const authorize = vi.fn()
      .mockRejectedValueOnce(new Error("sender grant was revoked"))
      .mockResolvedValueOnce(undefined);
    adminRpc
      .mockResolvedValueOnce({ data: { ok: true, state: "failed_not_dispatched" }, error: null })
      .mockResolvedValueOnce({ data: { ok: true, state: "accepted", providerMessageId: "ext-1" }, error: null });

    const first = await sendSmsToContact(
      fakeSupabase({
        contacts: [{ data: CONTACT_ROW, error: null }],
        properties: [{ data: PROPERTY_ROW, error: null }],
        messages: [
          { data: { id: "msg-failed" }, error: null },
          { data: null, error: null },
        ],
      }),
      {
        origin: "manual",
        contactId: CONTACT_ID,
        propertyId: PROPERTY_ID,
        body: "hello",
        from: "+18163706846",
        repSmsReceipt: receipt(1),
      },
      { provider, authorize },
    );

    expect(first).toEqual({
      status: "provider_failed",
      messageId: "msg-failed",
      error: "sender grant was revoked",
      providerAttempted: false,
    });
    expect(provider.sendSms).not.toHaveBeenCalled();
    expect(adminRpc).toHaveBeenNthCalledWith(1, "fn_record_rep_sms_delivery_result", expect.objectContaining({
      p_receipt_id: receipt(1).receiptId,
      p_claim_token: receipt(1).claimToken,
      p_claim_generation: 1,
      p_state: "failed_not_dispatched",
      p_provider_error: "sender grant was revoked",
    }));

    const second = await sendSmsToContact(
      fakeSupabase({
        contacts: [{ data: CONTACT_ROW, error: null }],
        properties: [{ data: PROPERTY_ROW, error: null }],
        messages: [
          { data: { id: "msg-retry" }, error: null },
          { data: { id: "msg-retry" }, error: null },
        ],
        webhook_events: [{ data: [], error: null }],
      }),
      {
        origin: "manual",
        contactId: CONTACT_ID,
        propertyId: PROPERTY_ID,
        body: "hello",
        from: "+18163706846",
        repSmsReceipt: receipt(2),
      },
      { provider, authorize },
    );

    expect(second).toEqual({ status: "sent", messageId: "msg-retry", externalId: "ext-1" });
    expect(provider.sendSms).toHaveBeenCalledTimes(1);
    expect(authorize).toHaveBeenCalledWith("msg-failed");
    expect(authorize).toHaveBeenCalledWith("msg-retry");
    expect(adminRpc).toHaveBeenNthCalledWith(2, "fn_record_rep_sms_delivery_result", expect.objectContaining({
      p_receipt_id: receipt(2).receiptId,
      p_claim_token: receipt(2).claimToken,
      p_claim_generation: 2,
      p_state: "accepted",
      p_provider_message_id: "ext-1",
    }));
  });
});

 it("refuses training before queue creation or provider resolution", async () => {
  vi.mocked(assertNotTrainingTarget).mockRejectedValueOnce(new Error("Internal training"));
  vi.mocked(getMessagingProvider).mockClear();
  const client = fakeSupabase({});
  const fromSpy = vi.spyOn(client, "from");
  await expect(sendSmsToContact(client, { origin: "manual", contactId: CONTACT_ID, propertyId: PROPERTY_ID, body: "Practice", queueOnly: true })).rejects.toThrow("Internal training");
  expect(getMessagingProvider).not.toHaveBeenCalled();
  expect(fromSpy).not.toHaveBeenCalled();
 });

const HOSTILE_OPEN = { needs_human_attention: true, last_ai_escalation_reason: `${HOSTILE_NEEDS_CONFIRM_REASON}:in-2` };
const HOSTILE_CLEARED = { needs_human_attention: false, last_ai_escalation_reason: `${HOSTILE_NEEDS_CONFIRM_REASON}:in-2` };
const NO_HOLD = { needs_human_attention: false, last_ai_escalation_reason: null };
const SEQ = { enrollmentId: "enr-1", stepId: "step-1", claimId: "claim-1" };

/** Property reads in order: main lookup, fresh re-check, final dispatch-boundary hold read. */
function holdSupabase(fresh: Record<string, unknown>, final: Record<string, unknown> = fresh) {
  return fakeSupabase({
    contacts: [
      { data: CONTACT_ROW, error: null },
      { data: { do_not_contact: false, sms_opted_out: false }, error: null },
    ],
    properties: [
      { data: { ...PROPERTY_ROW, ...fresh }, error: null },
      { data: { outreach_dispo: null, ...fresh }, error: null },
      { data: { ...final }, error: null },
    ],
    messages: Array.from({ length: 6 }, () => ({ data: { id: "msg-h" }, error: null })),
    campaigns: Array.from({ length: 4 }, () => ({ data: { status: "active", paused_at: null }, error: null })),
  });
}

describe("sendSmsToContact — open stop-texting / hostile hold (Jarrad 2026-11-08)", () => {
  it.each([
    ["stop-texting", `${OPTOUT_PHRASE_NEEDS_CONFIRM_REASON}:in-1`],
    ["hostile", `${HOSTILE_NEEDS_CONFIRM_REASON}:in-2`],
  ])("blocks a drip/sequence send to an open %s hold", async (_l, reason) => {
    const provider = fakeProvider();
    vi.mocked(getMessagingProvider).mockReturnValue(provider);
    const outcome = await sendSmsToContact(holdSupabase({ needs_human_attention: true, last_ai_escalation_reason: reason }), {
      origin: "automated", contactId: CONTACT_ID, propertyId: PROPERTY_ID, body: "hello", from: "+18165550145", sequenceContext: SEQ,
    });
    expect(provider.sendSms).not.toHaveBeenCalled();
    expect(outcome).toMatchObject({ status: "blocked_automated_suppressed", source: "open_confirm_hold", messageId: "msg-h" });
  });

  it("blocks a sequence send when the hold is committed after the first fresh check (pre-authorization read)", async () => {
    const provider = fakeProvider();
    vi.mocked(getMessagingProvider).mockReturnValue(provider);
    const outcome = await sendSmsToContact(holdSupabase(NO_HOLD, HOSTILE_OPEN), {
      origin: "automated", contactId: CONTACT_ID, propertyId: PROPERTY_ID, body: "hello", from: "+18165550145", sequenceContext: SEQ,
    });
    expect(provider.sendSms).not.toHaveBeenCalled();
    expect(outcome).toMatchObject({ status: "blocked_automated_suppressed", source: "open_confirm_hold" });
  });

  it("holds a sequence send when the hold read fails, before sequence authorization (fail closed)", async () => {
    const provider = fakeProvider();
    vi.mocked(getMessagingProvider).mockReturnValue(provider);
    const failing = fakeSupabase({
        contacts: [{ data: CONTACT_ROW, error: null }, { data: { do_not_contact: false, sms_opted_out: false }, error: null }],
        properties: [
          { data: PROPERTY_ROW, error: null },
          { data: { outreach_dispo: null, ...NO_HOLD }, error: null },
          { data: null, error: { message: "read timeout" } },
        ],
        messages: Array.from({ length: 6 }, () => ({ data: { id: "msg-h" }, error: null })),
      });
    const outcome = await sendSmsToContact(failing,
      { origin: "automated", contactId: CONTACT_ID, propertyId: PROPERTY_ID, body: "hello", from: "+18165550145", sequenceContext: SEQ },
    );
    expect(provider.sendSms).not.toHaveBeenCalled();
    expect(outcome).toMatchObject({ status: "blocked_fresh_state_unavailable", error: "read timeout" });
    // The sequence authorization RPC never ran, so the claim is still
    // `not_attempted` and the tick can retire it and retry (see tick.test.ts).
    expect(failing.rpc).not.toHaveBeenCalled();
  });

  it("sends a drip/sequence text once the hold is cleared", async () => {
    const provider = fakeProvider();
    vi.mocked(getMessagingProvider).mockReturnValue(provider);
    const outcome = await sendSmsToContact(holdSupabase(HOSTILE_CLEARED), {
      origin: "automated", contactId: CONTACT_ID, propertyId: PROPERTY_ID, body: "hello", from: "+18165550145", sequenceContext: SEQ,
    });
    expect(provider.sendSms).toHaveBeenCalledTimes(1);
    expect(outcome).toMatchObject({ status: "sent", messageId: "msg-h" });
  });

  it("does not apply the hold to a non-campaign, non-sequence automated send (AI reply)", async () => {
    const provider = fakeProvider();
    vi.mocked(getMessagingProvider).mockReturnValue(provider);
    const outcome = await sendSmsToContact(holdSupabase(HOSTILE_OPEN), {
      origin: "automated", contactId: CONTACT_ID, propertyId: PROPERTY_ID, body: "hello", from: "+18165550145",
    });
    expect(provider.sendSms).toHaveBeenCalledTimes(1);
    expect(outcome).toMatchObject({ status: "sent" });
  });

  it("a manual inbox send to a property with an open hold still sends", async () => {
    const provider = fakeProvider();
    vi.mocked(getMessagingProvider).mockReturnValue(provider);
    const outcome = await sendSmsToContact(holdSupabase(HOSTILE_OPEN), {
      origin: "manual", contactId: CONTACT_ID, propertyId: PROPERTY_ID, body: "hello", from: "+18165550145",
    });
    expect(provider.sendSms).toHaveBeenCalledTimes(1);
    expect(outcome).toMatchObject({ status: "sent" });
  });

  it("a person-initiated held draft to a property with an open hold still sends", async () => {
    const provider = fakeProvider();
    vi.mocked(getMessagingProvider).mockReturnValue(provider);
    const outcome = await sendSmsToContact(holdSupabase(HOSTILE_OPEN), {
      origin: "automated", personInitiated: true, contactId: CONTACT_ID, propertyId: PROPERTY_ID, body: "hello", from: "+18165550145",
      sequenceContext: SEQ,
    });
    expect(provider.sendSms).toHaveBeenCalledTimes(1);
    expect(outcome).toMatchObject({ status: "sent" });
  });
});

describe("releaseQueuedMessage — open stop-texting / hostile hold", () => {
  function queuedRow(campaignId: string | null) {
    return {
      id: "queued-h", status: "queued", provider: "fake-test-provider", org_id: PROPERTY_ROW.org_id,
      campaign_id: campaignId, contact_id: CONTACT_ID, property_id: PROPERTY_ID,
      body: "Hi there, Mel with BMH here.", from_address: "+18165550145", to_address: CONTACT_ROW.phone_1,
      scheduled_for: null, metadata: { sendOrigin: "automated" },
    };
  }
  function releaseSupabase(fresh: Record<string, unknown>, final: Record<string, unknown> = fresh) {
    return fakeSupabase({
      messages: Array.from({ length: 12 }, (_, i) =>
        i === 0 ? { data: queuedRow("camp-1"), error: null } : { data: { id: "queued-h", body: queuedRow("camp-1").body }, error: null }),
      campaigns: Array.from({ length: 4 }, () => ({ data: { status: "active", paused_at: null }, error: null })),
      contacts: [{ data: CONTACT_ROW, error: null }, { data: { do_not_contact: false, sms_opted_out: false }, error: null }],
      properties: [
        { data: PROPERTY_ROW, error: null },
        { data: { outreach_dispo: null, ...fresh }, error: null },
        { data: { ...final }, error: null },
      ],
    });
  }

  it("holds a queued campaign row for a property with an open hostile hold", async () => {
    const provider = fakeProvider();
    vi.mocked(getMessagingProvider).mockReturnValue(provider);
    const outcome = await releaseQueuedMessage(releaseSupabase(HOSTILE_OPEN), "queued-h");
    expect(provider.sendSms).not.toHaveBeenCalled();
    expect(outcome).toMatchObject({ status: "blocked_automated_suppressed", source: "open_confirm_hold" });
  });

  it("holds a queued campaign row when the hold is committed after the first check but before dispatch", async () => {
    const provider = fakeProvider();
    vi.mocked(getMessagingProvider).mockReturnValue(provider);
    const outcome = await releaseQueuedMessage(releaseSupabase(NO_HOLD, HOSTILE_OPEN), "queued-h");
    expect(provider.sendSms).not.toHaveBeenCalled();
    expect(outcome).toMatchObject({ status: "blocked_automated_suppressed", source: "open_confirm_hold" });
  });
});

describe("sendSmsToContact — established sender (SMS_ESTABLISHED_SENDER_ENABLED)", () => {
  const KC = "+18165550145";
  const LOCAL = "+13175550101";
  const SAVANNAH = "+19125550102";
  const OFF_CATALOG = "+16145550199";
  const SELLER = CONTACT_ROW.phone_1;
  const ORG = PROPERTY_ROW.org_id;
  const BODY = "Hi, Mel with BMH here.";
  type Row = Record<string, unknown>;
  type Query = { table: string; op: "select" | "insert" | "update"; select: string; filters: Row; payload?: Row };

  /** In-memory tables behind the few PostgREST calls the send path makes; records every query. */
  function memoryDb(tables: Record<string, Row[]>, opts: { historyError?: string; catalogError?: string; afterHistory?: () => void } = {}) {
    const queries: Query[] = [];
    let nextId = 0;
    const from = (table: string) => {
      const query: Query = { table, op: "select", select: "", filters: {} };
      queries.push(query);
      const tests: Array<(row: Row) => boolean> = [];
      const orders: Array<[string, boolean]> = [];
      let max = Infinity;
      const run = (): { data: Row[] | null; error: { message: string } | null } => {
        const rows = (tables[table] ??= []);
        if (query.op === "insert") {
          const created = { id: `new-${++nextId}`, ...query.payload };
          rows.push(created);
          return { data: [created], error: null };
        }
        const isHistory = isHistoryQuery(query);
        if (isHistory && opts.historyError) return { data: null, error: { message: opts.historyError } };
        if (table === "provider_sender_numbers" && opts.catalogError) return { data: null, error: { message: opts.catalogError } };
        const matched = rows.filter((row) => tests.every((test) => test(row)));
        if (query.op === "update") {
          matched.forEach((row) => Object.assign(row, query.payload));
          return { data: matched, error: null };
        }
        matched.sort((a, b) => {
          for (const [key, ascending] of orders) {
            if (a[key] !== b[key]) return (String(a[key]) < String(b[key]) ? -1 : 1) * (ascending ? 1 : -1);
          }
          return 0;
        });
        const data = matched.slice(0, max).map((row) => ({
          ...row,
          repSms: (row.metadata as Row | null | undefined)?.repSms ?? null,
        }));
        if (isHistory) opts.afterHistory?.();
        return { data, error: null };
      };
      const one = async () => {
        const result = run();
        return { data: result.data?.[0] ?? null, error: result.error };
      };
      const builder: Record<string, unknown> = {
        select: (columns: string) => { query.select = columns; return builder; },
        eq: (key: string, value: unknown) => { query.filters[key] = value; tests.push((row) => row[key] === value); return builder; },
        in: (key: string, values: unknown[]) => { tests.push((row) => values.includes(row[key])); return builder; },
        not: (key: string) => { tests.push((row) => row[key] != null); return builder; },
        order: (key: string, o: { ascending: boolean }) => { orders.push([key, o.ascending]); return builder; },
        limit: (n: number) => { max = n; return builder; },
        insert: (payload: Row) => { query.op = "insert"; query.payload = payload; return builder; },
        update: (payload: Row) => { query.op = "update"; query.payload = payload; return builder; },
        maybeSingle: one,
        single: one,
        then: (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) =>
          Promise.resolve().then(run).then(resolve, reject),
      };
      return builder;
    };
    return { client: { from, rpc: vi.fn() } as never, queries, tables };
  }
  const isHistoryQuery = (query: Query) =>
    query.table === "messages" && query.op === "select" && query.select.includes("sent_at");

  let seq = 0;
  function out(over: Row = {}): Row {
    seq += 1;
    return {
      id: `hist-${String(seq).padStart(4, "0")}`, org_id: ORG, channel: "sms", direction: "outbound", provider: "sendillo",
      from_address: LOCAL, to_address: SELLER, status: "delivered",
      created_at: "2026-12-01T15:00:00+00:00", sent_at: "2026-12-01T15:00:01+00:00", metadata: null, ...over,
    };
  }
  function inbound(to_address: string): Row {
    return {
      id: "in-1", org_id: ORG, channel: "sms", direction: "inbound", provider: "sendillo", status: "received",
      contact_id: CONTACT_ID, property_id: PROPERTY_ID, from_address: SELLER, to_address, created_at: "2026-12-02T15:00:00+00:00",
    };
  }

  async function run(
    history: Row[],
    o: {
      input?: Partial<Parameters<typeof sendSmsToContact>[1]>;
      flag?: string;
      send?: (client: never) => Promise<unknown>;
      inactive?: string[];
      tables?: Record<string, Row[]>;
      db?: Parameters<typeof memoryDb>[1];
    } = {},
  ) {
    vi.stubEnv("SENDILLO_ORG_ID", ORG);
    vi.stubEnv("SMS_ESTABLISHED_SENDER_ENABLED", o.flag ?? "true");
    const provider = {
      ...fakeProvider(),
      providerId: "sendillo",
      getDefaultFromNumber: () => KC,
      listPurchasedNumbers: vi.fn(),
    };
    vi.mocked(getMessagingProvider).mockReturnValue(provider);
    const db = memoryDb({
      contacts: [{ ...CONTACT_ROW }],
      properties: [{ ...PROPERTY_ROW }],
      messages: history,
      provider_sender_numbers: [KC, LOCAL, SAVANNAH].map((phone_e164) => ({
        org_id: ORG, provider: "sendillo", phone_e164, status: o.inactive?.includes(phone_e164) ? "inactive" : "active",
      })),
      ...o.tables,
    }, o.db);
    const outcome = o.send ? (await o.send(db.client)) as Awaited<ReturnType<typeof sendSmsToContact>> : await sendSmsToContact(db.client, {
      origin: "manual", contactId: CONTACT_ID, propertyId: PROPERTY_ID, body: BODY,
      requireStickyFrom: true, allowDefaultFromWhenNoSticky: true, ...o.input,
    });
    const inserted = db.queries.find((q) => q.table === "messages" && q.op === "insert")?.payload;
    return {
      outcome, provider, inserted, db,
      metadata: inserted?.metadata as Row | undefined,
      sentFrom: provider.sendSms.mock.calls[0]?.[0].from as string | undefined,
      historyReads: db.queries.filter(isHistoryQuery).length,
      catalogReads: db.queries.filter((q) => q.table === "provider_sender_numbers").length,
    };
  }

  afterEach(() => vi.unstubAllEnvs());

  it("U1: flag off -> default, no history query, no stamp", async () => {
    for (const flag of ["", "false"]) {
      const r = await run([out()], { flag });
      expect(r.sentFrom).toBe(KC);
      expect(r.historyReads).toBe(0);
      expect(r.catalogReads).toBe(1);
      expect(Object.keys(r.metadata!)).toEqual(["providerAttempt"]);
    }
  });

  it("U2: E1 on the local number -> local, stamped, catalog read once, caller metadata kept", async () => {
    const r = await run([out({ id: "e1" })], { input: { metadata: { generated_by: "sequence_tick" } } });
    expect(r.outcome.status).toBe("sent");
    expect(r.sentFrom).toBe(LOCAL);
    expect(r.inserted!.from_address).toBe(LOCAL);
    expect(r.metadata).toMatchObject({
      generated_by: "sequence_tick", providerAttempt: expect.any(Object),
      senderSource: "established", senderEvidenceId: "e1", senderEvidenceTier: "E1",
    });
    expect(r.catalogReads).toBe(1);
  });

  it("U3: a sticky inbound wins and issues no history query", async () => {
    const r = await run([out(), inbound(SAVANNAH)]);
    expect(r.sentFrom).toBe(SAVANNAH);
    expect(r.historyReads).toBe(0);
    expect(r.metadata).toMatchObject({ senderSource: "sticky" });
    expect(r.metadata).not.toHaveProperty("senderEvidenceId");
  });

  it("U4: an explicit from wins and issues no history query", async () => {
    const r = await run([out()], { input: { from: SAVANNAH } });
    expect(r.sentFrom).toBe(SAVANNAH);
    expect(r.historyReads).toBe(0);
    expect(r.metadata).toMatchObject({ senderSource: "explicit" });
  });

  it("U5: a campaign Delivery sender wins", async () => {
    const r = await run([out()], {
      input: { campaignId: "camp-1" },
      tables: {
        campaigns: [{ id: "camp-1", status: "active" }],
        campaign_delivery_settings: [{ campaign_id: "camp-1", provider: "sendillo", sender_number: SAVANNAH, from_address: SAVANNAH }],
      },
    });
    expect(r.sentFrom).toBe(SAVANNAH);
    expect(r.historyReads).toBe(0);
    expect(r.metadata).toMatchObject({ senderSource: "campaign" });
  });

  it("U6: only rep rows on another number -> default", async () => {
    const r = await run([out({ metadata: { repSms: { actorUserId: "u1" } } })]);
    expect(r.sentFrom).toBe(KC);
    expect(r.metadata).toMatchObject({ senderSource: "default" });
    expect(r.catalogReads).toBe(1);
  });

  it("U7: a newer row from a non-catalog number is ignored", async () => {
    const r = await run([
      out(),
      out({ from_address: OFF_CATALOG, created_at: "2026-12-05T15:00:00+00:00", sent_at: "2026-12-05T15:00:01+00:00" }),
    ]);
    expect(r.sentFrom).toBe(LOCAL);
  });

  it.each(["queued", "pending", "failed"])("U8: only a %s row on the local number -> local (E2)", async (status) => {
    const r = await run([out({ status, sent_at: null })]);
    expect(r.sentFrom).toBe(LOCAL);
    expect(r.metadata).toMatchObject({ senderSource: "established", senderEvidenceTier: "E2" });
  });

  it("U9: an older delivered KC row beats a newer failed local row", async () => {
    const r = await run([
      out({ from_address: KC }),
      out({ status: "failed", created_at: "2026-12-05T15:00:00+00:00", sent_at: null }),
    ]);
    expect(r.sentFrom).toBe(KC);
    expect(r.metadata).toMatchObject({ senderSource: "established", senderEvidenceTier: "E1" });
  });

  it("U10: delivered KC, then delivered local -> local", async () => {
    const r = await run([
      out({ from_address: KC }),
      out({ created_at: "2026-12-05T15:00:00+00:00", sent_at: "2026-12-05T15:00:01+00:00" }),
    ]);
    expect(r.sentFrom).toBe(LOCAL);
  });

  it.each([
    ["U11", KC, LOCAL],
    ["U12", LOCAL, KC],
  ])("%s: out-of-order release, created Monday and sent Wednesday (%s) beats created and sent Tuesday (%s)", async (_id, released, tuesday) => {
    const r = await run([
      out({ from_address: released, created_at: "2026-11-30T15:00:00+00:00", sent_at: "2026-12-02T15:00:00+00:00" }),
      out({ from_address: tuesday, created_at: "2026-12-01T15:00:00+00:00", sent_at: "2026-12-01T15:00:01+00:00" }),
    ]);
    expect(r.sentFrom).toBe(released);
  });

  it("U13: a legacy sent row with null sent_at ranks by created_at", async () => {
    const r = await run([
      out({ from_address: KC, status: "sent", created_at: "2026-12-01T15:00:00+00:00", sent_at: "2026-12-01T15:00:01+00:00" }),
      out({ status: "sent", created_at: "2026-12-03T15:00:00+00:00", sent_at: null }),
    ]);
    expect(r.sentFrom).toBe(LOCAL);
  });

  it.each([true, false])("U14: a catalog-inactive established number blocks, default never used (queueOnly=%s)", async (queueOnly) => {
    const r = await run([out()], { inactive: [LOCAL], input: { queueOnly } });
    expect(r.outcome).toMatchObject({
      status: "blocked_no_approved_sender", senderSource: "established", reason: expect.stringContaining(LOCAL),
    });
    expect(r.provider.sendSms).not.toHaveBeenCalled();
    expect(r.inserted).toBeUndefined();
  });

  it("U14: also blocks (never db_error) for a caller that sets neither sticky flag", async () => {
    const r = await run([out()], { inactive: [LOCAL], input: { requireStickyFrom: false, allowDefaultFromWhenNoSticky: false } });
    expect(r.outcome).toMatchObject({ status: "blocked_no_approved_sender", senderSource: "established" });
  });

  it("a default-source block keeps its old shape: no senderSource", async () => {
    const r = await run([], { inactive: [KC] });
    expect(r.outcome).toEqual({
      status: "blocked_no_approved_sender", reason: "no approved sender for first-touch sequence send",
    });
  });

  it.each([
    ["history error", { db: { historyError: "read timeout" } }, 1],
    ["catalog error", { db: { catalogError: "read timeout" } }, 1],
    ["500 rows", {}, 500],
  ] as const)("U15: %s -> prefixed db_error, default never used", async (_label, o, count) => {
    const r = await run(Array.from({ length: count }, () => out()), o);
    expect(r.outcome.status).toBe("db_error");
    expect((r.outcome as { error: string }).error).toMatch(/^established sender lookup failed:/);
    expect(r.provider.sendSms).not.toHaveBeenCalled();
    expect(r.inserted).toBeUndefined();
  });

  it("U16: no history -> default, stamped", async () => {
    const r = await run([]);
    expect(r.sentFrom).toBe(KC);
    expect(r.historyReads).toBe(1);
    expect(r.metadata).toMatchObject({ senderSource: "default" });
  });

  it("U17: a sticky-only caller never reaches the step", async () => {
    const r = await run([out()], { input: { allowDefaultFromWhenNoSticky: false } });
    expect(r.outcome).toMatchObject({ status: "db_error", error: expect.stringContaining("No sticky sending number") });
    expect(r.historyReads).toBe(0);
  });

  it("U18: queueOnly stamps the row with the local number and the evidence", async () => {
    const r = await run([out({ id: "e1" })], { input: { queueOnly: true, metadata: { note: "keep" } } });
    expect(r.outcome.status).toBe("queued");
    expect(r.inserted).toMatchObject({ status: "queued", from_address: LOCAL });
    expect(r.metadata).toEqual({
      note: "keep", sendOrigin: "manual", senderSource: "established", senderEvidenceId: "e1", senderEvidenceTier: "E1",
    });
    const off = await run([out()], { flag: "", input: { queueOnly: true } });
    expect(off.inserted).toMatchObject({ from_address: KC });
    expect(off.metadata).toEqual({ sendOrigin: "manual" });
  });

  it("U19: history for a different phone of the same contact -> default", async () => {
    const r = await run([out({ to_address: "+13175550188", contact_id: CONTACT_ID })]);
    expect(r.sentFrom).toBe(KC);
  });

  it("U20: one history statement, so a queued -> sent transition can never hide the history", async () => {
    for (const status of ["queued", "sent"]) {
      const r = await run([out({ status, sent_at: null })]);
      expect(r.sentFrom).toBe(LOCAL);
      expect(r.historyReads).toBe(1);
    }
    const moving = out({ status: "queued", sent_at: null });
    const r = await run([moving], { db: { afterHistory: () => { moving.status = "sent"; } } });
    expect(r.sentFrom).toBe(LOCAL);
    expect(r.historyReads).toBe(1);
  });

  it("a rep SMS send is not stamped", async () => {
    const metadata = { repSms: { actorUserId: "u1" } };
    const r = await run([], { input: { from: SAVANNAH, metadata } });
    expect(r.outcome.status).toBe("sent");
    expect(Object.keys(r.metadata!).sort()).toEqual(["providerAttempt", "repSms"]);
  });

  describe("the stamp survives every later write to the row (final stored metadata)", () => {
    const STAMP = { senderSource: "established", senderEvidenceId: "e1", senderEvidenceTier: "E1" };
    // What the lead page passes in auto mode.
    const input = { metadata: { note: "keep", senderMode: "auto" } };
    const ambiguous = () => new ProviderError("timed out", "sendillo", { ambiguousDelivery: true });
    /** Sends once (or throws `error`) and returns the row as it is finally stored. */
    async function finalRow(flag: string, over: Partial<Parameters<typeof sendSmsToContact>[1]> = {}, error?: Error) {
      const r = await run([out({ id: "e1" })], {
        flag,
        send: async (client) => {
          const provider = vi.mocked(getMessagingProvider)() as unknown as ReturnType<typeof fakeProvider>;
          if (error) provider.sendSms.mockRejectedValue(error);
          return sendSmsToContact(client, {
            origin: "manual", contactId: CONTACT_ID, propertyId: PROPERTY_ID, body: BODY,
            requireStickyFrom: true, allowDefaultFromWhenNoSticky: true, ...input, ...over,
          });
        },
      });
      return { ...r, row: r.db.tables.messages!.find((m) => m.id === "new-1")! };
    }
    const attempt = { pendingAt: expect.any(String), maxPendingMs: expect.any(Number), terminal: true };
    const cases: Array<[string, string, Parameters<typeof finalRow>[1], Error | undefined, Row]> = [
      ["sent", "sent", {}, undefined, { ...input.metadata, providerStatus: "queued", raw: {} }],
      ["provider failure", "failed", {}, new Error("boom"), {
        ...input.metadata, providerAttempt: { ...attempt, outcome: expect.any(String) },
      }],
      ["ambiguous provider result", "failed", {}, ambiguous(), {
        ...input.metadata, providerOutcome: "provider_unknown", providerAttempt: { ...attempt, retryable: false },
      }],
      ["refused before the provider", "failed", { beforeProviderSubmit: async () => false }, undefined, {
        ...input.metadata, abortedBeforeProvider: true,
      }],
    ];

    it.each(cases)("immediate send, %s: stamped with the flag on, unchanged with it off", async (_label, status, over, error, base) => {
      const on = await finalRow("true", over, error);
      expect(on.row).toMatchObject({ status, from_address: LOCAL });
      expect(on.row.metadata).toEqual({ ...base, ...STAMP });
      const off = await finalRow("", over, error);
      expect(off.row).toMatchObject({ status, from_address: KC });
      expect(off.row.metadata).toEqual(base);
      expect(Object.keys(off.row.metadata as Row)).toEqual(Object.keys(base));
    });

    it.each([
      ["sent", undefined, "sent"],
      ["failed", new Error("boom"), "failed"],
      ["ambiguous", ambiguous(), "failed"],
      ["deferred for a provider retry", new ProviderError("slow down", "sendillo", { status: 429 }), "queued"],
    ] as const)("queued, then released: %s", async (_label, error, status) => {
      for (const flag of ["true", ""]) {
        const r = await finalRow(flag, { queueOnly: true });
        expect(r.outcome.status).toBe("queued");
        if (error) r.provider.sendSms.mockRejectedValue(error);
        r.row.org_id = ORG; // the database fills this in
        const enqueued = { ...(r.row.metadata as Row) };
        await releaseQueuedMessage(r.db.client, "new-1");
        expect(r.provider.sendSms).toHaveBeenCalledTimes(1);
        expect(r.row.status).toBe(status);
        // Release only adds its own keys to what was stored at enqueue.
        expect(r.row.metadata).toMatchObject(enqueued);
        if (flag) expect(r.row.metadata).toMatchObject({ ...STAMP, senderMode: "auto" });
        else expect(r.row.metadata).not.toHaveProperty("senderSource");
      }
    });
  });

  it("the opening-identity rule still applies to the selected pair", async () => {
    const plain = { input: { body: "Checking back on the house." } };
    expect((await run([out()], plain)).sentFrom).toBe(LOCAL);
    const refused = await run([out({ status: "failed", sent_at: null })], plain);
    expect(refused.outcome).toMatchObject({ status: "db_error", error: expect.stringContaining("Mel with BMH") });
    expect(refused.provider.sendSms).not.toHaveBeenCalled();
  });

  describe("lead page: composer and inline reply in auto mode", () => {
    /** The real server action over the in-memory tables; `shown` is the number a stale page still displays. */
    const submit = (shown: string | null, mode: "auto" | "explicit" = "auto", body = BODY) => async (client: never) => {
      leadPage.createClient.mockResolvedValue(client);
      const result = await sendSmsFromLeadStamped(PROPERTY_ID, body, shown, false, SELLER, null, mode);
      if (!result.ok) throw new Error(result.error.message);
      return result.data.outcome;
    };
    const tables = { properties: [{ ...PROPERTY_ROW, homeowner_contact_id: CONTACT_ID }] };
    const preview = (client: never) =>
      loadAutomaticSender(client, { orgId: ORG, contactId: CONTACT_ID, propertyId: PROPERTY_ID, toAddress: SELLER });

    it("a local-history seller is answered from the local number even when the page shows the default", async () => {
      // The history sits on another property of the same phone.
      const r = await run([out({ property_id: "another-property" })], { tables, send: submit(KC) });
      expect(r.sentFrom).toBe(LOCAL);
      expect(r.metadata).toMatchObject({ senderMode: "auto", senderSource: "established" });
    });

    it("a genuine reply is answered from the number the seller texted", async () => {
      const r = await run([out(), inbound(SAVANNAH)], { tables, send: submit(null) });
      expect(r.sentFrom).toBe(SAVANNAH);
      expect(r.metadata).toMatchObject({ senderMode: "auto", senderSource: "sticky" });
    });

    it("no history falls to the default", async () => {
      const r = await run([], { tables, send: submit(null) });
      expect(r.sentFrom).toBe(KC);
      expect(r.metadata).toMatchObject({ senderMode: "auto", senderSource: "default" });
    });

    it("a deliberate pick is honoured and not stamped auto", async () => {
      const r = await run([out()], { tables, send: submit(SAVANNAH, "explicit") });
      expect(r.sentFrom).toBe(SAVANNAH);
      expect(r.metadata).not.toHaveProperty("senderMode");
    });

    it("an unavailable or unreadable established number blocks, identity-bearing body included", async () => {
      const blocked = await run([out()], { tables, inactive: [LOCAL], send: submit(KC, "auto", "Hi, Mel with BMH here.") });
      expect(blocked.outcome).toMatchObject({ status: "blocked_no_approved_sender", senderSource: "established" });
      expect(blocked.provider.sendSms).not.toHaveBeenCalled();
      const failed = await run([out()], { tables, db: { historyError: "boom" }, send: submit(KC) });
      expect(failed.outcome).toMatchObject({ status: "db_error" });
      expect(failed.provider.sendSms).not.toHaveBeenCalled();
    });

    it("the display preview follows the same resolution and writes nothing", async () => {
      const shown = async (history: Row[], o: Parameters<typeof run>[1] = {}) => {
        const r = await run(history, { ...o, send: preview });
        expect(r.db.queries.every((q) => q.op === "select")).toBe(true);
        return r.outcome;
      };
      expect(await shown([out()])).toEqual({ state: "auto", number: LOCAL });
      expect(await shown([out(), inbound(SAVANNAH)])).toEqual({ state: "auto", number: SAVANNAH });
      expect(await shown([])).toEqual({ state: "auto", number: KC });
      expect(await shown([out()], { inactive: [LOCAL] })).toEqual({ state: "unavailable" });
      expect(await shown([out()], { db: { historyError: "boom" } })).toEqual({ state: "error" });
      vi.mocked(getMessagingProvider).mockImplementationOnce(() => { throw new Error("misconfigured"); });
      expect(await preview({} as never)).toEqual({ state: "error" });
    });
  });
});

describe("campaign texts use the 10:00–19:00 recipient-local window", () => {
  beforeEach(async () => {
    const actual = await vi.importActual<typeof import("./quiet-hours")>("./quiet-hours");
    vi.mocked(checkQuietHours).mockImplementation(actual.checkQuietHours);
    const campaign = await vi.importActual<typeof import("./campaign-send-window")>("./campaign-send-window");
    vi.mocked(checkCampaignSendWindow).mockImplementation(campaign.checkCampaignSendWindow);
    vi.useFakeTimers({ toFake: ["Date"] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  /** Release a synthetic queued row; the claim returns nothing, so an open
   *  window stops at "another worker claimed" without a provider call. */
  async function release(state: string, now: string, campaignId: string | null) {
    vi.setSystemTime(new Date(now));
    const provider = fakeProvider();
    vi.mocked(getMessagingProvider).mockReturnValue(provider);
    const supabase = fakeSupabase({
      messages: [
        {
          data: {
            id: "queued-w", status: "queued", provider: provider.providerId, org_id: PROPERTY_ROW.org_id,
            campaign_id: campaignId, contact_id: CONTACT_ID, property_id: PROPERTY_ID,
            body: "Hi there, Mel with BMH here. Synthetic text.", from_address: "+18165550145",
            to_address: CONTACT_ROW.phone_1, scheduled_for: null,
            metadata: { sendOrigin: campaignId ? "automated" : "manual" },
          },
          error: null,
        },
        ...(campaignId ? [{ data: [], error: null }, { data: [], error: null }, { data: [], error: null }] : []), // pace: in flight, last sent, last contact
        { data: null, error: null }, // queued → pending claim
      ],
      campaigns: [
        { data: { status: "completed" }, error: null },
        { data: { pace_seconds: 60 }, error: null },
      ],
      contacts: [{ data: CONTACT_ROW, error: null }],
      properties: [{ data: { ...PROPERTY_ROW, state }, error: null }],
    });
    const outcome = await releaseQueuedMessage(supabase, "queued-w");
    expect(provider.sendSms).not.toHaveBeenCalled();
    return outcome;
  }

  const REACHED_CLAIM = { status: "db_error", error: "another worker claimed this queued message" };

  it.each([
    ["OH", "2026-06-15T13:59:00Z", "09:59"],
    ["OH", "2026-06-15T23:00:00Z", "19:00"],
    ["MO", "2026-06-15T14:59:00Z", "09:59"],
    ["MO", "2026-06-16T00:00:00Z", "19:00"],
  ])("campaign row in %s at %s (%s local) is blocked, not failed", async (state, now, localTime) => {
    const outcome = await release(state, now, "camp-w");
    expect(outcome).toMatchObject({
      status: "blocked_quiet_hours",
      check: { reason: "outside_window", localTime },
      reason: expect.stringContaining("Campaign texts send 10:00–19:00"),
    });
  });

  it.each([
    ["OH", "2026-06-15T14:00:00Z"],
    ["OH", "2026-06-15T22:59:00Z"],
    ["MO", "2026-06-15T15:00:00Z"],
    ["MO", "2026-06-15T23:59:00Z"],
  ])("campaign row in %s at %s passes the window", async (state, now) => {
    expect(await release(state, now, "camp-w")).toEqual(REACHED_CLAIM);
  });

  it.each([
    ["OH", "2026-06-15T12:30:00Z"],
    ["OH", "2026-06-16T00:30:00Z"],
    ["MO", "2026-06-15T13:30:00Z"],
    ["MO", "2026-06-16T01:30:00Z"],
  ])("non-campaign queued reply in %s at 08:30 / 20:30 local (%s) still passes", async (state, now) => {
    expect(await release(state, now, null)).toEqual(REACHED_CLAIM);
  });

  it.each(["2026-06-15T13:30:00Z", "2026-06-16T01:30:00Z"])(
    "immediate reply at 08:30 / 20:30 Central (%s) still sends",
    async (now) => {
      vi.setSystemTime(new Date(now));
      const provider = fakeProvider();
      vi.mocked(getMessagingProvider).mockReturnValue(provider);
      const supabase = fakeSupabase({
        contacts: [{ data: CONTACT_ROW, error: null }],
        properties: [{ data: PROPERTY_ROW, error: null }],
        messages: [
          { data: { id: "msg-w" }, error: null },
          { data: { id: "msg-w" }, error: null },
        ],
        webhook_events: [{ data: [], error: null }],
      });
      const outcome = await sendSmsToContact(supabase, {
        origin: "manual", contactId: CONTACT_ID, propertyId: PROPERTY_ID,
        body: "hello", from: "+18165550145",
      });
      expect(outcome.status).toBe("sent");
    },
  );
});

describe("releaseQueuedMessage — campaign pace", () => {
  const NOW = "2026-06-15T17:00:00.000Z";
  const PACE_SECONDS = 120;
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(NOW));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  type PaceReads = { inFlight?: unknown[]; lastSentAt?: string; contactedAt?: string };
  const paceRows = ({ inFlight = [], lastSentAt, contactedAt }: PaceReads) => [
    { data: inFlight, error: null },
    ...(inFlight.length ? [] : [
      { data: lastSentAt ? [{ sent_at: lastSentAt }] : [], error: null },
      { data: contactedAt ? [{ contacted_at: contactedAt }] : [], error: null },
    ]),
  ];
  const metadata = { sendOrigin: "manual" };

  async function release(before: PaceReads, after: PaceReads = {}, campaignId: string | null = "camp-p", sendError?: Error) {
    const provider = fakeProvider();
    if (sendError) vi.mocked(provider.sendSms).mockRejectedValue(sendError);
    vi.mocked(getMessagingProvider).mockReturnValue(provider);
    const body = "Hi there, Mel with BMH here. Synthetic text.";
    const updates: unknown[] = [];
    const supabase = fakeSupabase({
      messages: [
        {
          data: {
            id: "queued-p", status: "queued", provider: provider.providerId, org_id: PROPERTY_ROW.org_id,
            campaign_id: campaignId, contact_id: CONTACT_ID, property_id: PROPERTY_ID, body,
            from_address: "+18165550145", to_address: CONTACT_ROW.phone_1, scheduled_for: null, metadata,
          },
          error: null,
        },
        ...(campaignId ? paceRows(before) : []),
        { data: { id: "queued-p", body }, error: null }, // claim
        ...(campaignId ? paceRows(after) : []),
        { data: { id: "queued-p" }, error: null }, // sent, or put back
        { data: null, error: null }, // takeover hook read-back
      ],
      campaigns: Array.from({ length: 5 }, () => ({ data: { status: "active", pace_seconds: PACE_SECONDS }, error: null })),
      contacts: [{ data: CONTACT_ROW, error: null }],
      properties: [{ data: PROPERTY_ROW, error: null }],
    });
    const from = supabase.from;
    supabase.from = (table: string) => {
      const builder = from(table);
      builder.update = (payload: unknown) => {
        updates.push(payload);
        return builder;
      };
      return builder;
    };
    return { outcome: await releaseQueuedMessage(supabase, "queued-p"), provider, updates };
  }

  it("holds a text until one full pace interval after the campaign's last one, without touching the row", async () => {
    const { outcome, provider, updates } = await release({ lastSentAt: "2026-06-15T16:59:00.000Z" });
    expect(outcome).toEqual({ status: "blocked_not_due", messageId: "queued-p", retryAt: "2026-06-15T17:01:00.000Z" });
    expect(provider.sendSms).not.toHaveBeenCalled();
    expect(updates).toEqual([]);
  });

  it("sends once exactly one interval has passed", async () => {
    const { outcome, provider } = await release({ lastSentAt: "2026-06-15T16:58:00.000Z" });
    expect(outcome.status).toBe("sent");
    expect(provider.sendSms).toHaveBeenCalledTimes(1);
  });

  it("holds while another text of the campaign is in flight", async () => {
    const { outcome, provider } = await release({ inFlight: [{ id: "other" }] });
    expect(outcome).toMatchObject({ status: "blocked_not_due", retryAt: "2026-06-15T17:02:00.000Z" });
    expect(provider.sendSms).not.toHaveBeenCalled();
  });

  it("overlapping workers: puts the claimed row back as it was when another claim appears", async () => {
    const { outcome, provider, updates } = await release({}, { inFlight: [{ id: "other" }] });
    expect(outcome.status).toBe("blocked_not_due");
    expect(provider.sendSms).not.toHaveBeenCalled();
    expect(updates).toEqual([
      expect.objectContaining({ status: "pending" }),
      { status: "queued", metadata },
    ]);
  });

  it("holds after an attempt that may have reached the provider, though nothing was marked sent", async () => {
    const { outcome, provider, updates } = await release({ lastSentAt: "2026-06-15T16:50:00.000Z", contactedAt: "2026-06-15T16:59:00.000Z" });
    expect(outcome).toEqual({ status: "blocked_not_due", messageId: "queued-p", retryAt: "2026-06-15T17:01:00.000Z" });
    expect(provider.sendSms).not.toHaveBeenCalled();
    expect(updates).toEqual([]);
  });

  it.each([
    ["transport failure", new ProviderError("synthetic", "sendillo", { transportFailure: true }), true],
    ["retryable rejection", new ProviderError("synthetic", "sendillo", { status: 429 }), true],
    ["final rejection", new ProviderError("synthetic", "sendillo", { status: 400 }), true],
    ["never sent", new ProviderError("synthetic", "sendillo", { notSent: true }), false],
  ])("%s: records contact with the provider only when there may have been some", async (_name, error, stamped) => {
    const { provider, updates } = await release({}, {}, "camp-p", error);
    expect(provider.sendSms).toHaveBeenCalledTimes(1);
    const last = updates.at(-1) as { metadata: Record<string, unknown> };
    expect(last.metadata.providerContactedAt).toBe(stamped ? NOW : undefined);
  });

  it("19:00 passes during the last checks: no provider call, row put back as it was", async () => {
    const closed = { ok: false, reason: "outside_window", localTime: "19:00", timezone: "America/Chicago" };
    const open = vi.mocked(checkCampaignSendWindow).getMockImplementation()!;
    vi.mocked(checkCampaignSendWindow).mockImplementationOnce(open).mockReturnValueOnce(closed as never);
    const { outcome, provider, updates } = await release({});
    expect(outcome).toMatchObject({ status: "blocked_quiet_hours", check: closed });
    expect(provider.sendSms).not.toHaveBeenCalled();
    expect(updates).toEqual([expect.objectContaining({ status: "pending" }), { status: "queued", metadata }]);
  });

  it("does not pace non-campaign texts", async () => {
    const { outcome, provider } = await release({}, {}, null);
    expect(outcome.status).toBe("sent");
    expect(provider.sendSms).toHaveBeenCalledTimes(1);
  });
});
