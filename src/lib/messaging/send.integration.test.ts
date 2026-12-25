import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { releaseQueuedMessage, sendSmsToContact } from "@/lib/messaging/send";
import { recordConsentEvent } from "@/lib/messaging/consent";
import { loadEstablishedSender } from "@/lib/messaging/established-sender";
import {
  applyPhoneLevelOptOut,
  recordSmsPhoneSuppression,
} from "@/lib/messaging/opt-out-phone";
import {
  getMockMessageLog,
  resetMockState,
} from "@/lib/messaging/providers/mock";
import { SELLER_REMINDER_COPY } from "@/lib/my-leads/seller-reminder-copy";
import { buildSellerReminderBody } from "@/lib/my-leads/seller-reminder";
import { sendNormaPrecallSms } from "@/lib/norma/precall-sms";
import { createTestClient } from "@tests/integration/client";
import {
  getCanonicalTestOrgId,
  seedTwoOrgs,
  TEST_ORG_B_ID,
} from "@tests/integration/fixtures/multi-user";
import {
  MOCK_SENDER_PRIMARY,
  MOCK_SENDER_SECONDARY,
  seedSenderCatalog,
} from "@tests/integration/delivery";
import { resetTenantTables } from "@tests/integration/reset";

// MESSAGING_PROVIDER=mock comes from vitest.integration.config.ts — the
// real Dialpad adapter never gets loaded during these tests.

const supabase = createTestClient();
const ORIGINAL_ENV = {
  MESSAGING_PROVIDER: process.env.MESSAGING_PROVIDER,
  SENDILLO_API_KEY: process.env.SENDILLO_API_KEY,
  SENDILLO_FROM_NUMBER: process.env.SENDILLO_FROM_NUMBER,
  SENDILLO_ORG_ID: process.env.SENDILLO_ORG_ID,
};
const SAFE_SEND_WINDOW = new Date("2026-07-02T18:00:00Z");

async function withSafeSendWindow<T>(fn: () => Promise<T>): Promise<T> {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(SAFE_SEND_WINDOW);
  try {
    return await fn();
  } finally {
    vi.useRealTimers();
  }
}

async function seed(params: {
  doNotContact?: boolean;
  phone?: string | null;
  phone1Type?: "mobile" | "landline" | "unknown";
  phone2?: string | null;
  phone2Type?: "mobile" | "landline" | "unknown";
  state?: string;
  withConsent?: boolean;
  consentOccurredAt?: Date;
}): Promise<{ contactId: string; propertyId: string }> {
  const phone1 = params.phone === undefined ? "+18165559999" : params.phone;
  const { data: contact } = await supabase
    .from("contacts")
    .insert({
      first_name: "Integration",
      last_name: "Test",
      phone_1: phone1,
      phone_1_type: phone1 ? (params.phone1Type ?? "mobile") : "unknown",
      phone_2: params.phone2 ?? null,
      phone_2_type: params.phone2 ? (params.phone2Type ?? "mobile") : "unknown",
      do_not_contact: params.doNotContact ?? false,
    })
    .select("id")
    .single();
  const { data: property } = await supabase
    .from("properties")
    .insert({
      address: "1 Integration Ln",
      state: params.state ?? "MO",
      homeowner_contact_id: contact!.id,
    })
    .select("id")
    .single();
  if (params.withConsent) {
    await recordConsentEvent(supabase, {
      contactId: contact!.id,
      channel: "sms",
      eventType: "opt_in_marketing_written",
      source: "integration-test",
      occurredAt: params.consentOccurredAt,
    });
  }
  return { contactId: contact!.id, propertyId: property!.id };
}

async function getOrgId(): Promise<string> {
  return getCanonicalTestOrgId(supabase);
}

describe("sendSmsToContact (integration)", () => {
  beforeEach(async () => {
    resetMockState();
    await resetTenantTables(supabase);
    // Release-time sender guard: queued rows carry from_address (the mock
    // provider default) and must resolve to an active synced sender.
    // reset_tenant_tables truncates the catalog, so reseed both mock
    // numbers for every test; the empty-inventory test deletes them.
    await seedSenderCatalog(supabase, await getOrgId(), [
      MOCK_SENDER_PRIMARY,
      MOCK_SENDER_SECONDARY,
    ]);
    // Sendillo is selected by a handful of release tests below. Keep the
    // application-scoped provider key fenced to the integration tenant.
    process.env.SENDILLO_ORG_ID = await getOrgId();
  });

  afterEach(() => {
    process.env.MESSAGING_PROVIDER = ORIGINAL_ENV.MESSAGING_PROVIDER;
    process.env.SENDILLO_API_KEY = ORIGINAL_ENV.SENDILLO_API_KEY;
    process.env.SENDILLO_FROM_NUMBER = ORIGINAL_ENV.SENDILLO_FROM_NUMBER;
    process.env.SENDILLO_ORG_ID = ORIGINAL_ENV.SENDILLO_ORG_ID;
  });

  it("happy path: marketing consent + business hours → message row sent", async () => {
    await withSafeSendWindow(async () => {
      const { contactId, propertyId } = await seed({ withConsent: true });

      const outcome = await sendSmsToContact(supabase, {
        origin: "manual",
        contactId,
        propertyId,
        body: "Hey — quick question about your property Mel with BMH.",
      });
      expect(outcome.status).toBe("sent");

      const { data: msg } = await supabase
        .from("messages")
        .select(
          "status, direction, external_id, body, contact_id, property_id, conversation_id, campaign_id",
        )
        .eq("contact_id", contactId)
        .single();
      expect(msg?.status).toBe("sent");
      expect(msg?.direction).toBe("outbound");
      expect(msg?.external_id).toMatch(/^mock_/);
      expect(msg?.property_id).toBe(propertyId);
      expect(msg?.conversation_id).toBeTruthy();
      expect(msg?.campaign_id).toBeNull();
    });
  });

  it("sends a sticky reply from the most recent inbound business number", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-07-02T18:00:00Z"));
    try {
      const phone = "+18165559999";
      const { contactId, propertyId } = await seed({
        phone,
        withConsent: true,
      });
      await supabase.from("messages").insert({
        channel: "sms",
        direction: "inbound",
        status: "received",
        provider: "mock",
        contact_id: contactId,
        property_id: propertyId,
        from_address: phone,
        to_address: MOCK_SENDER_SECONDARY,
        body: "seller texted secondary sender",
      });

      const outcome = await sendSmsToContact(supabase, {
        origin: "manual",
        contactId,
        propertyId,
        body: "Reply from the same sender",
        to: phone,
        requireStickyFrom: true,
      });

      expect(outcome.status).toBe("sent");
      const lastCall = getMockMessageLog().at(-1);
      expect(lastCall?.input.from).toBe(MOCK_SENDER_SECONDARY);

      const { data: outbound } = await supabase
        .from("messages")
        .select("from_address, to_address, body")
        .eq("direction", "outbound")
        .eq("contact_id", contactId)
        .single();
      expect(outbound).toMatchObject({
        from_address: MOCK_SENDER_SECONDARY,
        to_address: phone,
        body: "Reply from the same sender",
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("requires identity for an anonymous first send despite wrong-business, failed, and queued history, then preserves an established reply", async () => {
    await withSafeSendWindow(async () => {
      const phone = "+18165553001";
      const { contactId, propertyId } = await seed({ phone, withConsent: true });
      const orgId = await getOrgId();

      const { error: anchorError } = await supabase.from("messages").insert([
        {
          org_id: orgId,
          channel: "sms",
          direction: "inbound",
          status: "received",
          provider: "mock",
          created_at: "2026-07-02T17:59:00.000Z",
          contact_id: contactId,
          property_id: propertyId,
          from_address: phone,
          to_address: MOCK_SENDER_SECONDARY,
          body: "Inbound message to the other business number",
        },
        {
          org_id: orgId,
          channel: "sms",
          direction: "outbound",
          status: "failed",
          provider: "mock",
          created_at: "2026-07-02T17:59:10.000Z",
          contact_id: contactId,
          property_id: propertyId,
          from_address: MOCK_SENDER_PRIMARY,
          to_address: phone,
          body: "Failed anonymous opener",
        },
        {
          org_id: orgId,
          channel: "sms",
          direction: "outbound",
          status: "queued",
          provider: "mock",
          created_at: "2026-07-02T17:59:20.000Z",
          contact_id: contactId,
          property_id: propertyId,
          from_address: MOCK_SENDER_PRIMARY,
          to_address: phone,
          body: "Queued anonymous opener",
        },
      ]);
      expect(anchorError).toBeNull();

      const callsBefore = getMockMessageLog().length;
      const anonymous = await sendSmsToContact(supabase, {
        origin: "manual",
        contactId,
        propertyId,
        from: MOCK_SENDER_PRIMARY,
        body: "Anonymous first touch",
      });
      expect(anonymous.status).toBe("db_error");
      if (anonymous.status === "db_error") {
        expect(anonymous.error).toMatch(/Opening SMS must identify the sender/i);
      }
      expect(getMockMessageLog()).toHaveLength(callsBefore);

      const establishedReply = {
        channel: "sms" as const,
        direction: "inbound" as const,
        status: "received" as const,
        provider: "mock" as const,
        created_at: "2026-07-02T18:00:00.000Z",
        contact_id: contactId,
        property_id: propertyId,
        from_address: phone,
        to_address: MOCK_SENDER_PRIMARY,
        body: "Inbound message to the established business number",
      };
      const { data: inbound, error: inboundError } = await supabase
        .from("messages")
        .insert(establishedReply)
        .select("id")
        .single();
      expect(inboundError).toBeNull();
      expect(inbound?.id).toBeTruthy();

      const replyBody = "Reply from the established conversation";
      const reply = await sendSmsToContact(supabase, {
        origin: "manual",
        contactId,
        propertyId,
        body: replyBody,
      });
      expect(reply.status).toBe("sent");
      if (reply.status !== "sent") return;
      expect(getMockMessageLog()).toHaveLength(callsBefore + 1);
      expect(getMockMessageLog().at(-1)?.input.body).toBe(replyBody);

      const { data: replyRow, error: replyRowError } = await supabase
        .from("messages")
        .select("status, body, from_address, to_address")
        .eq("id", reply.messageId)
        .single();
      expect(replyRowError).toBeNull();
      expect(replyRow).toMatchObject({
        status: "sent",
        body: replyBody,
        from_address: MOCK_SENDER_PRIMARY,
        to_address: phone,
      });
    });
  });

  it("blocks an unmarked legacy queued opener without matching history but releases unchanged after matching inbound", async () => {
    await withSafeSendWindow(async () => {
      const phone = "+18165553002";
      const { contactId, propertyId } = await seed({ phone, withConsent: true });
      const orgId = await getOrgId();

      const { data: queued, error: queuedInsertError } = await supabase
        .from("messages")
        .insert({
          org_id: orgId,
          channel: "sms",
          direction: "outbound",
          status: "queued",
          provider: "mock",
          contact_id: contactId,
          property_id: propertyId,
          from_address: MOCK_SENDER_PRIMARY,
          to_address: phone,
          body: "Legacy queued anonymous opener",
        })
        .select("id")
        .single();
      expect(queuedInsertError).toBeNull();
      expect(queued?.id).toBeTruthy();
      if (!queued) return;

      const callsBefore = getMockMessageLog().length;
      const blocked = await releaseQueuedMessage(supabase, queued.id);
      expect(blocked.status).toBe("db_error");
      if (blocked.status === "db_error") {
        expect(blocked.error).toMatch(/Opening SMS must identify the sender/i);
      }
      expect(getMockMessageLog()).toHaveLength(callsBefore);

      const { data: blockedRow, error: blockedRowError } = await supabase
        .from("messages")
        .select("status, error_message")
        .eq("id", queued.id)
        .single();
      expect(blockedRowError).toBeNull();
      expect(blockedRow?.status).toBe("failed");
      expect(blockedRow?.error_message).toMatch(/Opening SMS must identify the sender/i);

      const { data: inbound, error: inboundError } = await supabase
        .from("messages")
        .insert({
          org_id: orgId,
          channel: "sms",
          direction: "inbound",
          status: "received",
          provider: "mock",
          contact_id: contactId,
          property_id: propertyId,
          from_address: phone,
          to_address: MOCK_SENDER_PRIMARY,
          body: "Matching inbound reply",
        })
        .select("id")
        .single();
      expect(inboundError).toBeNull();
      expect(inbound?.id).toBeTruthy();

      const releasedBody = "Legacy queued reply after inbound";
      const { data: releasable, error: releasableInsertError } = await supabase
        .from("messages")
        .insert({
          org_id: orgId,
          channel: "sms",
          direction: "outbound",
          status: "queued",
          provider: "mock",
          contact_id: contactId,
          property_id: propertyId,
          from_address: MOCK_SENDER_PRIMARY,
          to_address: phone,
          body: releasedBody,
        })
        .select("id")
        .single();
      expect(releasableInsertError).toBeNull();
      expect(releasable?.id).toBeTruthy();
      if (!releasable) return;

      const release = await releaseQueuedMessage(supabase, releasable.id);
      expect(release.status).toBe("sent");
      if (release.status !== "sent") return;
      expect(getMockMessageLog()).toHaveLength(callsBefore + 1);
      expect(getMockMessageLog().at(-1)?.input.body).toBe(releasedBody);

      const { data: releasedRow, error: releasedRowError } = await supabase
        .from("messages")
        .select("status, body, from_address, to_address")
        .eq("id", releasable.id)
        .single();
      expect(releasedRowError).toBeNull();
      expect(releasedRow).toMatchObject({
        status: "sent",
        body: releasedBody,
        from_address: MOCK_SENDER_PRIMARY,
        to_address: phone,
      });
    });
  });

  it("blocks an explicit unapproved immediate sender before provider use", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-07-02T18:00:00Z"));
    try {
      const { contactId, propertyId } = await seed({ withConsent: true });
      const callsBefore = getMockMessageLog().length;

      const outcome = await sendSmsToContact(supabase, {
        origin: "manual",
        contactId,
        propertyId,
        body: "Do not send this",
        from: "+15550009999",
      });

      expect(outcome.status).toBe("db_error");
      if (outcome.status === "db_error") {
        expect(outcome.error).toMatch(/approved sender inventory/i);
      }
      expect(getMockMessageLog()).toHaveLength(callsBefore);
      const { count } = await supabase
        .from("messages")
        .select("*", { count: "exact", head: true })
        .eq("contact_id", contactId);
      expect(count).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not block when no consent event exists and quiet hours allow sending", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-06-08T18:00:00Z"));
    const { contactId, propertyId } = await seed({ withConsent: false });
    try {
      const outcome = await sendSmsToContact(supabase, {
        origin: "manual",
        contactId,
        propertyId,
        body: "hi Mel with BMH.",
      });
      expect(outcome.status).toBe("sent");

      const { data: rows } = await supabase
        .from("messages")
        .select("status, conversation_id")
        .eq("contact_id", contactId);
      expect(rows).toHaveLength(1);
      expect(rows?.[0]?.status).toBe("sent");
      expect(rows?.[0]?.conversation_id).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it("blocks with blocked_terminal_dispo when contact has opted out after opt-in", async () => {
    const optInAt = new Date("2026-08-01T12:00:00.000Z");
    const optOutAt = new Date("2026-08-01T12:00:01.000Z");
    const { contactId, propertyId } = await seed({
      withConsent: true,
      consentOccurredAt: optInAt,
    });
    const optOut = await recordConsentEvent(supabase, {
      contactId,
      channel: "sms",
      eventType: "opt_out",
      source: "integration-test-opt-out",
      occurredAt: optOutAt,
    });
    expect(optOut.inserted).toBe(true);
    const outcome = await sendSmsToContact(supabase, {
      origin: "manual",
      contactId,
      propertyId,
      body: "hi",
    });
    expect(outcome.status).toBe("blocked_terminal_dispo");
  });

  it("blocks before insert when contact is marked do_not_contact", async () => {
    const { contactId, propertyId } = await seed({
      doNotContact: true,
      withConsent: true,
    });
    const outcome = await sendSmsToContact(supabase, {
      origin: "manual",
      contactId,
      propertyId,
      body: "should never insert",
    });
    expect(outcome.status).toBe("blocked_terminal_dispo");
    if (outcome.status === "blocked_terminal_dispo") {
      expect(outcome.source).toBe("do_not_contact");
    }

    const { count } = await supabase
      .from("messages")
      .select("*", { count: "exact", head: true });
    expect(count).toBe(0);
  });

  it("blocks a re-imported contact when the same phone is suppressed", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-06-08T18:00:00Z"));
    const phone = "+18165551801";
    const original = await seed({ phone, withConsent: true });
    const orgId = await getOrgId();
    await recordSmsPhoneSuppression(supabase, {
      contactId: original.contactId,
      fromPhone: phone,
      orgId,
      source: "integration-test-reimport",
      sourceDetail: { reason: "original_contact_opted_out" },
      occurredAt: new Date("2026-06-08T17:00:00Z"),
      providerId: "mock",
    });
    const reimported = await seed({
      phone: "+18165551891",
      phone1Type: "landline",
      phone2: phone,
      phone2Type: "mobile",
      withConsent: true,
    });

    try {
      const { data: contact } = await supabase
        .from("contacts")
        .select("sms_opted_out")
        .eq("id", reimported.contactId)
        .single();
      expect(contact?.sms_opted_out).toBe(false);

      const outcome = await sendSmsToContact(supabase, {
        origin: "manual",
        contactId: reimported.contactId,
        propertyId: reimported.propertyId,
        body: "should never insert",
      });
      expect(outcome.status).toBe("blocked_terminal_dispo");
      if (outcome.status === "blocked_terminal_dispo") {
        expect(outcome.source).toBe("phone_suppression");
      }

      const { count } = await supabase
        .from("messages")
        .select("*", { count: "exact", head: true });
      expect(count).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("blocks queue creation when latest consent event is opt_out", async () => {
    const { contactId, propertyId } = await seed({ withConsent: true });
    await recordConsentEvent(supabase, {
      contactId,
      channel: "sms",
      eventType: "opt_out",
      source: "integration-test-queue-opt-out",
      occurredAt: new Date(Date.now() + 1000),
    });

    const outcome = await sendSmsToContact(supabase, {
      origin: "manual",
      contactId,
      propertyId,
      body: "should never queue",
      queueOnly: true,
    });
    expect(outcome.status).toBe("blocked_terminal_dispo");
    if (outcome.status === "blocked_terminal_dispo") {
      expect(outcome.source).toBe("consent_state");
    }

    const { count } = await supabase
      .from("messages")
      .select("*", { count: "exact", head: true });
    expect(count).toBe(0);
  });

  it("blocks queued-row creation for a re-imported suppressed phone", async () => {
    const phone = "+18165551802";
    const original = await seed({ phone, withConsent: true });
    const orgId = await getOrgId();
    await recordSmsPhoneSuppression(supabase, {
      contactId: original.contactId,
      fromPhone: phone,
      orgId,
      source: "integration-test-reimport-queue",
      sourceDetail: { reason: "original_contact_opted_out" },
      occurredAt: new Date("2026-06-08T17:00:00Z"),
      providerId: "mock",
    });
    const reimported = await seed({
      phone: "+18165551892",
      phone1Type: "landline",
      phone2: phone,
      phone2Type: "mobile",
      withConsent: true,
    });

    const outcome = await sendSmsToContact(supabase, {
      origin: "manual",
      contactId: reimported.contactId,
      propertyId: reimported.propertyId,
      body: "should never queue",
      queueOnly: true,
    });
    expect(outcome.status).toBe("blocked_terminal_dispo");
    if (outcome.status === "blocked_terminal_dispo") {
      expect(outcome.source).toBe("phone_suppression");
    }

    const { count } = await supabase
      .from("messages")
      .select("*", { count: "exact", head: true });
    expect(count).toBe(0);
  });

  it("blocks immediately on terminal outreach_dispo before inserting a message", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-06-08T18:00:00Z"));
    const { contactId, propertyId } = await seed({ withConsent: true });
    await supabase
      .from("properties")
      .update({ outreach_dispo: "wrong_number" })
      .eq("id", propertyId);

    try {
      const outcome = await sendSmsToContact(supabase, {
        origin: "manual",
        contactId,
        propertyId,
        body: "should never insert",
      });
      expect(outcome.status).toBe("blocked_terminal_dispo");

      const { count } = await supabase
        .from("messages")
        .select("*", { count: "exact", head: true });
      expect(count).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("blocks queue creation on terminal outreach_dispo before inserting a queued row", async () => {
    const { contactId, propertyId } = await seed({ withConsent: false });
    await supabase
      .from("properties")
      .update({ outreach_dispo: "dnc" })
      .eq("id", propertyId);

    const outcome = await sendSmsToContact(supabase, {
      origin: "manual",
      contactId,
      propertyId,
      body: "should never queue",
      queueOnly: true,
    });
    expect(outcome.status).toBe("blocked_terminal_dispo");

    const { count } = await supabase
      .from("messages")
      .select("*", { count: "exact", head: true });
    expect(count).toBe(0);
  });

  it("automated sends are blocked on a human-owned dispo the early SUPPRESSED_DISPOS check does not catch — zero provider calls", async () => {
    await withSafeSendWindow(async () => {
      const { contactId, propertyId } = await seed({ withConsent: true });
      await supabase
        .from("properties")
        .update({ outreach_dispo: "booked_appointment" })
        .eq("id", propertyId);

      const callsBefore = getMockMessageLog().length;
      const outcome = await sendSmsToContact(supabase, {
        origin: "automated",
        contactId,
        propertyId,
        body: "AI responder reply that must not fire Mel with BMH.",
      });

      expect(outcome.status).toBe("blocked_automated_suppressed");
      expect(getMockMessageLog()).toHaveLength(callsBefore);

      if (outcome.status === "blocked_automated_suppressed") {
        const { data: row } = await supabase
          .from("messages")
          .select("status, error_message")
          .eq("id", outcome.messageId)
          .single();
        expect(row?.status).toBe("failed");
        expect(row?.error_message).toMatch(/human-owned disposition/i);
      }
    });
  });

  it("manual sends stay unaffected by HUMAN_OWNED_DISPOS — a human agent can still text a just-booked thread", async () => {
    await withSafeSendWindow(async () => {
      const { contactId, propertyId } = await seed({ withConsent: true });
      await supabase
        .from("properties")
        .update({ outreach_dispo: "booked_appointment" })
        .eq("id", propertyId);

      const outcome = await sendSmsToContact(supabase, {
        origin: "manual",
        contactId,
        propertyId,
        body: "See you at 2pm tomorrow! Mel with BMH.",
      });

      expect(outcome.status).toBe("sent");
    });
  });

  it("blocks with no_phone when contact has no phone_1", async () => {
    const { contactId, propertyId } = await seed({
      phone: null,
      withConsent: true,
    });
    const outcome = await sendSmsToContact(supabase, {
      origin: "manual",
      contactId,
      propertyId,
      body: "hi",
    });
    expect(outcome.status).toBe("blocked_no_phone");
  });

  it("blocks with quiet_hours when property has an unknown state", async () => {
    const { contactId, propertyId } = await seed({
      state: "ZZ",
      withConsent: true,
    });
    const outcome = await sendSmsToContact(supabase, {
      origin: "manual",
      contactId,
      propertyId,
      body: "hi",
    });
    expect(outcome.status).toBe("blocked_quiet_hours");
    if (outcome.status === "blocked_quiet_hours") {
      expect(outcome.check.ok).toBe(false);
    }
  });

  it("queue path: writes status='queued' without a provider call, without consent check", async () => {
    // Deliberately no consent event — queue should STILL succeed,
    // because consent is re-checked at release time, not at queue time.
    const { contactId, propertyId } = await seed({ withConsent: false });

    const outcome = await sendSmsToContact(supabase, {
      origin: "manual",
      contactId,
      propertyId,
      body: "this is queued, not sent Mel with BMH.",
      queueOnly: true,
    });
    expect(outcome.status).toBe("queued");
    if (outcome.status !== "queued") return;

    const { data: row } = await supabase
      .from("messages")
      .select("status, direction, external_id, sent_at, conversation_id, campaign_id, to_address")
      .eq("id", outcome.messageId)
      .single();
    expect(row?.status).toBe("queued");
    expect(row?.direction).toBe("outbound");
    expect(row?.external_id).toBeNull();
    expect(row?.sent_at).toBeNull();
    expect(row?.conversation_id).toBeTruthy();
    expect(row?.campaign_id).toBeNull();
    expect(outcome.toAddress).toBe(row?.to_address);
  });

  it("stamps campaign_id on an immediate send when campaignId is provided", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-06-08T18:00:00Z"));
    const { contactId, propertyId } = await seed({ withConsent: true });

    try {
      const { data: campaign } = await supabase
        .from("campaigns")
        .insert({
          org_id: "00000000-0000-0000-0000-000000000bbb",
          name: `Campaign ${crypto.randomUUID()}`,
        })
        .select("id")
        .single();

      const outcome = await sendSmsToContact(supabase, {
        origin: "manual",
        contactId,
        propertyId,
        body: "campaign send Mel with BMH.",
        campaignId: campaign!.id,
      });
      expect(outcome.status).toBe("sent");

      const { data: row } = await supabase
        .from("messages")
        .select("campaign_id, status")
        .eq("contact_id", contactId)
        .eq("property_id", propertyId)
        .single();
      expect(row?.status).toBe("sent");
      expect(row?.campaign_id).toBe(campaign!.id);
    } finally {
      vi.useRealTimers();
    }
  });

  it("stamps campaign_id on a queued send when campaignId is provided", async () => {
    const { contactId, propertyId } = await seed({ withConsent: false });
    const { data: campaign } = await supabase
      .from("campaigns")
      .insert({
        org_id: "00000000-0000-0000-0000-000000000bbb",
        name: `Campaign ${crypto.randomUUID()}`,
      })
      .select("id")
      .single();

    const outcome = await sendSmsToContact(supabase, {
      origin: "manual",
      contactId,
      propertyId,
      body: "queued campaign send Mel with BMH.",
      queueOnly: true,
      campaignId: campaign!.id,
    });
    expect(outcome.status).toBe("queued");
    if (outcome.status !== "queued") return;

    const { data: row } = await supabase
      .from("messages")
      .select("campaign_id, status")
      .eq("id", outcome.messageId)
      .single();
    expect(row?.status).toBe("queued");
    expect(row?.campaign_id).toBe(campaign!.id);
  });

  it("skips a bulk-campaign queue when the resolved destination already has an outbound row", async () => {
    const phone = "+18165552222";
    const first = await seed({ phone, withConsent: false });
    // Keep phone_1 unique while resolving the same preferred mobile from
    // phone_2, matching the production multi-contact campaign case.
    const second = await seed({
      phone: "+18165558888",
      phone1Type: "landline",
      phone2: phone,
      phone2Type: "mobile",
      withConsent: false,
    });
    const { data: campaign } = await supabase
      .from("campaigns")
      .insert({
        org_id: "00000000-0000-0000-0000-000000000bbb",
        name: `Destination Dedupe ${crypto.randomUUID()}`,
      })
      .select("id")
      .single();
    expect(campaign?.id).toBeTruthy();
    if (!campaign?.id) return;

    const existing = await sendSmsToContact(supabase, {
      origin: "automated",
      contactId: first.contactId,
      propertyId: first.propertyId,
      body: "Existing campaign message Mel with BMH.",
      queueOnly: true,
      campaignId: campaign.id,
      dedupeCampaignDestination: true,
    });
    expect(existing.status).toBe("queued");
    if (existing.status !== "queued") return;

    const replay = await sendSmsToContact(supabase, {
      origin: "automated",
      contactId: first.contactId,
      propertyId: first.propertyId,
      body: "Existing campaign message Mel with BMH.",
      queueOnly: true,
      campaignId: campaign.id,
      dedupeCampaignDestination: true,
    });
    expect(replay).toMatchObject({ status: "queued", messageId: existing.messageId });

    const duplicate = await sendSmsToContact(supabase, {
      origin: "automated",
      contactId: second.contactId,
      propertyId: second.propertyId,
      body: "Duplicate destination message Mel with BMH.",
      queueOnly: true,
      campaignId: campaign.id,
      dedupeCampaignDestination: true,
    });
    expect(duplicate).toEqual({ status: "skipped_duplicate_destination" });

    const { count } = await supabase
      .from("messages")
      .select("*", { count: "exact", head: true })
      .eq("campaign_id", campaign.id)
      .eq("direction", "outbound");
    expect(count).toBe(1);
  });

  it("holds queue-only campaign messages when the campaign is paused", async () => {
    const { contactId, propertyId } = await seed({ withConsent: false });
    const scheduledFor = new Date("2026-06-30T18:05:00.000Z");
    const { data: campaign } = await supabase
      .from("campaigns")
      .insert({
        org_id: "00000000-0000-0000-0000-000000000bbb",
        name: `Paused Campaign ${crypto.randomUUID()}`,
        status: "paused",
      })
      .select("id")
      .single();

    const outcome = await sendSmsToContact(supabase, {
      origin: "manual",
      contactId,
      propertyId,
      body: "held campaign send Mel with BMH.",
      queueOnly: true,
      scheduledFor,
      campaignId: campaign!.id,
    });

    expect(outcome.status).toBe("paused");
    if (outcome.status !== "paused") return;

    const { data: row } = await supabase
      .from("messages")
      .select("campaign_id, status, scheduled_for, metadata")
      .eq("id", outcome.messageId)
      .single();
    expect(row?.campaign_id).toBe(campaign!.id);
    expect(row?.status).toBe("paused");
    expect(row?.scheduled_for).toBeNull();
    expect(row?.metadata).toMatchObject({
      campaignPause: {
        previousScheduledFor: scheduledFor.toISOString(),
        reason: "operator_pause",
      },
    });
  });

  it("release holds a queued campaign message when the campaign is paused", async () => {
    const { contactId, propertyId } = await seed({ withConsent: true });
    const { data: campaign } = await supabase
      .from("campaigns")
      .insert({
        org_id: "00000000-0000-0000-0000-000000000bbb",
        name: `Release Pause Campaign ${crypto.randomUUID()}`,
      })
      .select("id")
      .single();
    const queue = await sendSmsToContact(supabase, {
      origin: "manual",
      contactId,
      propertyId,
      body: "queued before pause Mel with BMH.",
      queueOnly: true,
      scheduledFor: new Date(Date.now() - 1000),
      campaignId: campaign!.id,
    });
    expect(queue.status).toBe("queued");
    if (queue.status !== "queued") return;

    await supabase
      .from("campaigns")
      .update({ status: "paused" })
      .eq("id", campaign!.id);

    const callsBefore = getMockMessageLog().length;
    const release = await releaseQueuedMessage(supabase, queue.messageId);

    expect(release.status).toBe("blocked_campaign_paused");
    expect(getMockMessageLog()).toHaveLength(callsBefore);

    const { data: row } = await supabase
      .from("messages")
      .select("status, scheduled_for, metadata")
      .eq("id", queue.messageId)
      .single();
    expect(row?.status).toBe("paused");
    expect(row?.scheduled_for).toBeNull();
    expect(row?.metadata).toMatchObject({
      campaignPause: {
        reason: "operator_pause",
      },
    });
  });

  it("reuses one conversation_id for repeated sends on the same contact/property thread", async () => {
    await withSafeSendWindow(async () => {
      const { contactId, propertyId } = await seed({ withConsent: true });

      const first = await sendSmsToContact(supabase, {
        origin: "manual",
        contactId,
        propertyId,
        body: "first send Mel with BMH.",
      });
      expect(first.status).toBe("sent");

      const second = await sendSmsToContact(supabase, {
        origin: "manual",
        contactId,
        propertyId,
        body: "second send",
      });
      expect(second.status).toBe("sent");

      const { data: rows } = await supabase
        .from("messages")
        .select("conversation_id")
        .eq("contact_id", contactId)
        .eq("property_id", propertyId)
        .order("created_at", { ascending: true });
      expect(rows).toBeDefined();
      expect(
        new Set(
          (rows ?? [])
            .map((row) => row.conversation_id)
            .filter((value): value is string => typeof value === "string"),
        ).size,
      ).toBe(1);
    });
  });

  it("release path: queued → sent, requires fresh consent check", async () => {
    await withSafeSendWindow(async () => {
      const { contactId, propertyId } = await seed({ withConsent: true });

      // Queue first.
      const queue = await sendSmsToContact(supabase, {
        origin: "manual",
        contactId,
        propertyId,
        body: "queued then released Mel with BMH.",
        queueOnly: true,
      });
      expect(queue.status).toBe("queued");
      if (queue.status !== "queued") return;

      // Release.
      const release = await releaseQueuedMessage(supabase, queue.messageId);
      expect(release.status).toBe("sent");

      const { data: row } = await supabase
        .from("messages")
        .select("status, external_id")
        .eq("id", queue.messageId)
        .single();
      expect(row?.status).toBe("sent");
      expect(row?.external_id).toMatch(/^mock_/);
    });
  });

  it("blocks with blocked_landline when phone_1 is classified landline", async () => {
    const { contactId, propertyId } = await seed({ withConsent: true });
    await supabase
      .from("contacts")
      .update({ phone_1_type: "landline" })
      .eq("id", contactId);

    const outcome = await sendSmsToContact(supabase, {
      origin: "manual",
      contactId,
      propertyId,
      body: "should never send",
    });
    expect(outcome.status).toBe("blocked_landline");

    const { count } = await supabase
      .from("messages")
      .select("*", { count: "exact", head: true });
    expect(count).toBe(0);
  });

  it("release fails permanently when the queued destination was classified landline and promoted out of slot 1", async () => {
    const { contactId, propertyId } = await seed({ withConsent: true });
    const queue = await sendSmsToContact(supabase, {
      origin: "manual",
      contactId,
      propertyId,
      body: "queued before classification Mel with BMH.",
      queueOnly: true,
    });
    expect(queue.status).toBe("queued");
    if (queue.status !== "queued") return;

    // Classification lands between queue and release: the queued-to
    // number turns out to be a landline, and a known mobile gets
    // promoted into slot 1 (backfill promotion). The queued to_address
    // now matches slot 2, not slot 1 — release must still catch it.
    await supabase
      .from("contacts")
      .update({
        phone_1: "+18165550001",
        phone_1_type: "mobile",
        phone_2: "+18165559999",
        phone_2_type: "landline",
      })
      .eq("id", contactId);

    const release = await releaseQueuedMessage(supabase, queue.messageId);
    expect(release.status).toBe("blocked_landline");

    // Failed permanently — the auto-send tick must not retry it.
    const { data: row } = await supabase
      .from("messages")
      .select("status, error_message")
      .eq("id", queue.messageId)
      .single();
    expect(row?.status).toBe("failed");
    expect(row?.error_message).toMatch(/landline/i);
  });

  it("release permanently fails when consent was revoked between queue and release", async () => {
    await withSafeSendWindow(async () => {
      const { contactId, propertyId } = await seed({
        withConsent: true,
        // Keep the event ordering explicit while Date is frozen below. The
        // consent reducer intentionally uses occurred_at, so equal implicit
        // timestamps make this fixture depend on the database's tie order.
        consentOccurredAt: new Date(SAFE_SEND_WINDOW.getTime() - 1000),
      });
      const queue = await sendSmsToContact(supabase, {
        origin: "manual",
        contactId,
        propertyId,
        body: "queued while consented Mel with BMH.",
        queueOnly: true,
      });
      expect(queue.status).toBe("queued");
      if (queue.status !== "queued") return;

      // Revoke between queue and release.
      await recordConsentEvent(supabase, {
        contactId,
        channel: "sms",
        eventType: "opt_out",
        source: "integration-test-mid-queue-revoke",
        occurredAt: new Date(SAFE_SEND_WINDOW.getTime() + 1000),
      });

      const release = await releaseQueuedMessage(supabase, queue.messageId);
      expect(release.status).toBe("blocked_terminal_dispo");

      const { data: row } = await supabase
        .from("messages")
        .select("status, error_message")
        .eq("id", queue.messageId)
        .single();
      expect(row?.status).toBe("failed");
      expect(row?.error_message).toMatch(/opted out/i);
    });
  });

  it("release-time automated boundary: a campaign SMS queued BEFORE a booking cannot release AFTER it — zero provider calls, terminal suppressed row", async () => {
    await withSafeSendWindow(async () => {
      const { contactId, propertyId } = await seed({ withConsent: true });
      const queue = await sendSmsToContact(supabase, {
        origin: "automated",
        contactId,
        propertyId,
        body: "queued before the property was booked Mel with BMH.",
        queueOnly: true,
      });
      expect(queue.status).toBe("queued");
      if (queue.status !== "queued") return;

      // Booking commits between queue and release.
      await supabase
        .from("properties")
        .update({ outreach_dispo: "booked_appointment" })
        .eq("id", propertyId);

      const callsBefore = getMockMessageLog().length;
      const release = await releaseQueuedMessage(supabase, queue.messageId);

      expect(release.status).toBe("blocked_automated_suppressed");
      // The core assertion: the provider was never called.
      expect(getMockMessageLog()).toHaveLength(callsBefore);

      const { data: row } = await supabase
        .from("messages")
        .select("status, error_message")
        .eq("id", queue.messageId)
        .single();
      expect(row?.status).toBe("failed");
      expect(row?.error_message).toMatch(/human-owned disposition/i);

      // Terminal — a retry-looping auto-send tick must not pick it back up.
      const retryRelease = await releaseQueuedMessage(supabase, queue.messageId);
      expect(retryRelease.status).toBe("db_error");
      expect(getMockMessageLog()).toHaveLength(callsBefore);
    });
  });

  it("release-time automated boundary: a manually-queued reply released after a booking still sends (manual provenance is consent-only)", async () => {
    await withSafeSendWindow(async () => {
      const { contactId, propertyId } = await seed({ withConsent: true });
      const queue = await sendSmsToContact(supabase, {
        origin: "manual",
        contactId,
        propertyId,
        body: "see you at 2pm tomorrow! Mel with BMH.",
        queueOnly: true,
      });
      expect(queue.status).toBe("queued");
      if (queue.status !== "queued") return;

      await supabase
        .from("properties")
        .update({ outreach_dispo: "booked_appointment" })
        .eq("id", propertyId);

      const release = await releaseQueuedMessage(supabase, queue.messageId);
      expect(release.status).toBe("sent");

      const { data: row } = await supabase
        .from("messages")
        .select("status")
        .eq("id", queue.messageId)
        .single();
      expect(row?.status).toBe("sent");
    });
  });

  it("release permanently fails when the queued phone is suppressed before release", async () => {
    const phone = "+18165551803";
    const { contactId, propertyId } = await seed({ phone, withConsent: true });
    const queue = await sendSmsToContact(supabase, {
      origin: "manual",
      contactId,
      propertyId,
      body: "queued before phone suppression Mel with BMH.",
      queueOnly: true,
    });
    expect(queue.status).toBe("queued");
    if (queue.status !== "queued") return;

    await recordSmsPhoneSuppression(supabase, {
      contactId,
      fromPhone: phone,
      orgId: await getOrgId(),
      source: "integration-test-mid-queue-phone-suppression",
      sourceDetail: { reason: "queued_phone_opted_out" },
      occurredAt: new Date("2026-06-08T17:00:00Z"),
      providerId: "mock",
    });

    const release = await releaseQueuedMessage(supabase, queue.messageId);
    expect(release.status).toBe("blocked_terminal_dispo");
    if (release.status === "blocked_terminal_dispo") {
      expect(release.source).toBe("phone_suppression");
    }

    const { data: row } = await supabase
      .from("messages")
      .select("status, error_message")
      .eq("id", queue.messageId)
      .single();
    expect(row?.status).toBe("failed");
    expect(row?.error_message).toMatch(/suppressed/i);
  });

  it("release permanently fails when a queued property's disposition became terminal", async () => {
    const { contactId, propertyId } = await seed({ withConsent: true });
    const queue = await sendSmsToContact(supabase, {
      origin: "manual",
      contactId,
      propertyId,
      body: "queued before wrong-number reply Mel with BMH.",
      queueOnly: true,
    });
    expect(queue.status).toBe("queued");
    if (queue.status !== "queued") return;

    await supabase
      .from("properties")
      .update({ outreach_dispo: "wrong_number" })
      .eq("id", propertyId);

    const release = await releaseQueuedMessage(supabase, queue.messageId);
    expect(release.status).toBe("blocked_terminal_dispo");

    const { data: row } = await supabase
      .from("messages")
      .select("status, error_message")
      .eq("id", queue.messageId)
      .single();
    expect(row?.status).toBe("failed");
    expect(row?.error_message).toMatch(/wrong_number/i);
  });

  it("release blocks when the queued row belongs to a different provider than the active one", async () => {
    process.env.MESSAGING_PROVIDER = "sendillo";
    process.env.SENDILLO_API_KEY = "sendillo-test-key";
    process.env.SENDILLO_FROM_NUMBER = "+18164876899";

    const { contactId, propertyId } = await seed({ withConsent: true });
    const { data: queued } = await supabase
      .from("messages")
      .insert({
        channel: "sms",
        direction: "outbound",
        status: "queued",
        provider: "mock",
        contact_id: contactId,
        property_id: propertyId,
        from_address: "+18163706846",
        to_address: "+18165559999",
        body: "provider mismatch Mel with BMH.",
      })
      .select("id")
      .single();

    const outcome = await releaseQueuedMessage(supabase, queued!.id);
    expect(outcome.status).toBe("db_error");
    if (outcome.status === "db_error") {
      expect(outcome.error).toMatch(/belongs to provider mock/i);
    }

    const { data: row } = await supabase
      .from("messages")
      .select("status, error_message")
      .eq("id", queued!.id)
      .single();
    expect(row?.status).toBe("failed");
    expect(row?.error_message).toMatch(/belongs to provider mock/i);
  });

  it("release fails a queued Sendillo row whose sender is not in the synced approved inventory", async () => {
    process.env.MESSAGING_PROVIDER = "sendillo";
    process.env.SENDILLO_API_KEY = "sendillo-test-key";
    process.env.SENDILLO_FROM_NUMBER = "+18164876899";

    // Non-empty sendillo inventory that does NOT contain the row's
    // from_address — the release guard must fail the row terminally.
    await seedSenderCatalog(supabase, await getOrgId(), ["+18164876899"], {
      provider: "sendillo",
    });

    const { contactId, propertyId } = await seed({ withConsent: true });
    const { data: queued } = await supabase
      .from("messages")
      .insert({
        channel: "sms",
        direction: "outbound",
        status: "queued",
        provider: "sendillo",
        contact_id: contactId,
        property_id: propertyId,
        from_address: "+12073049295",
        to_address: "+18165559999",
        body: "old sender Mel with BMH.",
      })
      .select("id")
      .single();

    const outcome = await releaseQueuedMessage(supabase, queued!.id);
    expect(outcome.status).toBe("db_error");
    if (outcome.status === "db_error") {
      expect(outcome.error).toMatch(/approved sendillo sender inventory/i);
    }

    const { data: row } = await supabase
      .from("messages")
      .select("status, error_message")
      .eq("id", queued!.id)
      .single();
    expect(row?.status).toBe("failed");
    expect(row?.error_message).toMatch(/approved sendillo sender inventory/i);
  });

  it("release defers a queued Sendillo row with no from_address instead of falling back to the env sender", async () => {
    process.env.MESSAGING_PROVIDER = "sendillo";
    process.env.SENDILLO_API_KEY = "sendillo-test-key";
    process.env.SENDILLO_FROM_NUMBER = "+18164876899";

    await seedSenderCatalog(supabase, await getOrgId(), ["+18164876899"], {
      provider: "sendillo",
    });

    const { contactId, propertyId } = await seed({ withConsent: true });
    const { data: queued } = await supabase
      .from("messages")
      .insert({
        channel: "sms",
        direction: "outbound",
        status: "queued",
        provider: "sendillo",
        contact_id: contactId,
        property_id: propertyId,
        from_address: null,
        to_address: "+18165559999",
        body: "missing sender snapshot Mel with BMH.",
      })
      .select("id")
      .single();

    const outcome = await releaseQueuedMessage(supabase, queued!.id);
    expect(outcome.status).toBe("provider_deferred");
    if (outcome.status === "provider_deferred") {
      expect(outcome.error).toMatch(/missing from_address/i);
      expect(new Date(outcome.retryAt).getTime()).toBeGreaterThan(Date.now());
    }
    expect(getMockMessageLog()).toHaveLength(0);

    const { data: row } = await supabase
      .from("messages")
      .select("status, error_message, external_id, failed_at, scheduled_for")
      .eq("id", queued!.id)
      .single();
    expect(row?.status).toBe("queued");
    expect(row?.external_id).toBeNull();
    expect(row?.failed_at).toBeNull();
    expect(row?.scheduled_for).toEqual(expect.any(String));
    expect(row?.error_message).toMatch(/missing from_address/i);
  });

  it("release defers a queued Sendillo row when the sender inventory has never been synced", async () => {
    process.env.MESSAGING_PROVIDER = "sendillo";
    process.env.SENDILLO_API_KEY = "sendillo-test-key";
    process.env.SENDILLO_FROM_NUMBER = "+18164876899";

    // No sendillo catalog rows at all — release must fail closed instead
    // of falling back to SENDILLO_FROM_NUMBER.
    const { contactId, propertyId } = await seed({ withConsent: true });
    const { data: queued } = await supabase
      .from("messages")
      .insert({
        channel: "sms",
        direction: "outbound",
        status: "queued",
        provider: "sendillo",
        contact_id: contactId,
        property_id: propertyId,
        from_address: "+18164876899",
        to_address: "+18165559999",
        body: "sender inventory never synced Mel with BMH.",
      })
      .select("id")
      .single();

    const outcome = await releaseQueuedMessage(supabase, queued!.id);
    expect(outcome.status).toBe("provider_deferred");
    if (outcome.status === "provider_deferred") {
      expect(outcome.error).toMatch(/no approved sender inventory has been synced/i);
    }

    const { data: row } = await supabase
      .from("messages")
      .select("status, error_message, failed_at, scheduled_for")
      .eq("id", queued!.id)
      .single();
    expect(row?.status).toBe("queued");
    expect(row?.error_message).toMatch(/no approved sender inventory has been synced/i);
    expect(row?.failed_at).toBeNull();
    expect(row?.scheduled_for).toEqual(expect.any(String));
  });

  it("release preserves queued metadata when the message is sent", async () => {
    await withSafeSendWindow(async () => {
      const { contactId, propertyId } = await seed({ withConsent: true });
      const queue = await sendSmsToContact(supabase, {
        origin: "manual",
        contactId,
        propertyId,
        body: "queued metadata survives release Mel with BMH.",
        queueOnly: true,
        metadata: {
          source: "send.integration.test",
          nested: { keep: true },
        },
      });
      expect(queue.status).toBe("queued");
      if (queue.status !== "queued") return;

      const release = await releaseQueuedMessage(supabase, queue.messageId);
      expect(release.status).toBe("sent");

      const { data: row } = await supabase
        .from("messages")
        .select("metadata")
        .eq("id", queue.messageId)
        .single();
      expect(row?.metadata).toMatchObject({
        source: "send.integration.test",
        nested: { keep: true },
        providerStatus: "sent",
      });
    });
  });

  // --------------------------------------------------------------------------
  // Send-now contract — relied on by the SMS Cockpit's reply box. Cockpit
  // calls sendSmsToContact with queueOnly=false; these tests anchor that
  // path explicitly so a regression that breaks live-reply gets caught.
  // --------------------------------------------------------------------------
  it("send-now: explicit queueOnly=false fires the provider immediately, no queued row sits around", async () => {
    await withSafeSendWindow(async () => {
      const { contactId, propertyId } = await seed({ withConsent: true });

      const outcome = await sendSmsToContact(supabase, {
        origin: "manual",
        contactId,
        propertyId,
        body: "live reply from cockpit Mel with BMH.",
        queueOnly: false,
      });
      expect(outcome.status).toBe("sent");

      const { data: rows } = await supabase
        .from("messages")
        .select("status")
        .eq("contact_id", contactId);
      expect(rows).toHaveLength(1);
      expect(rows![0].status).toBe("sent");
      // Specifically: no row in 'queued' state.
      expect(rows!.some((r) => r.status === "queued")).toBe(false);
    });
  });

  it("send-now: consent + quiet-hours gates still apply with queueOnly=false", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-06-08T18:00:00Z"));

    // No consent no longer blocks unless the contact explicitly opted out.
    const a = await seed({ phone: "+18165550101", withConsent: false });
    try {
      const noConsent = await sendSmsToContact(supabase, {
        origin: "manual",
        contactId: a.contactId,
        propertyId: a.propertyId,
        body: "should be allowed Mel with BMH.",
        queueOnly: false,
      });
      expect(noConsent.status).toBe("sent");

      // Unknown state → quiet-hours blocked even with explicit queueOnly: false.
      const b = await seed({
        phone: "+18165550102",
        state: "ZZ",
        withConsent: true,
      });
      const quietBlocked = await sendSmsToContact(supabase, {
        origin: "manual",
        contactId: b.contactId,
        propertyId: b.propertyId,
        body: "should be blocked",
        queueOnly: false,
      });
      expect(quietBlocked.status).toBe("blocked_quiet_hours");
    } finally {
      vi.useRealTimers();
    }
  });

  it("records provider_failed when the mock provider errors on FAIL prefix", async () => {
    await withSafeSendWindow(async () => {
      const { contactId, propertyId } = await seed({ withConsent: true });
      const outcome = await sendSmsToContact(supabase, {
        origin: "manual",
        contactId,
        propertyId,
        body: "FAIL: force the mock to reject Mel with BMH.",
      });
      expect(outcome.status).toBe("provider_failed");

      const { data: msg } = await supabase
        .from("messages")
        .select("status, error_message, metadata")
        .eq("contact_id", contactId)
        .single();
      expect(msg?.status).toBe("failed");
      expect(msg?.error_message).toMatch(/forced failure/i);
      expect(msg?.metadata).toMatchObject({
        providerAttempt: {
          terminal: true,
          maxPendingMs: 15 * 60_000,
        },
      });
    });
  });

  it("release defers transient provider failures back to queued with retry metadata", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-06-14T18:00:00Z"));
    try {
      const { contactId, propertyId } = await seed({ withConsent: true });
      const queue = await sendSmsToContact(supabase, {
        origin: "manual",
        contactId,
        propertyId,
        body: "FAIL-RATE_LIMIT: defer this queued message Mel with BMH.",
        queueOnly: true,
      });
      expect(queue.status).toBe("queued");
      if (queue.status !== "queued") return;

      const release = await releaseQueuedMessage(supabase, queue.messageId);
      expect(release.status).toBe("provider_deferred");
      if (release.status !== "provider_deferred") return;
      expect(release.attempt).toBe(1);

      const { data: row } = await supabase
        .from("messages")
        .select("status, scheduled_for, failed_at, metadata, error_message")
        .eq("id", queue.messageId)
        .single();
      expect(row?.status).toBe("queued");
      expect(row?.failed_at).toBeNull();
      expect(row?.error_message).toMatch(/429 rate limit/i);
      expect(new Date(row!.scheduled_for!).getTime()).toBeGreaterThan(
        Date.now(),
      );
      expect(row?.metadata).toMatchObject({
        providerRetry: {
          attempts: 1,
          transient: true,
          maxDeferAttempts: 3,
        },
      });

      const providerCallsAfterDefer = getMockMessageLog().length;
      const earlyRelease = await releaseQueuedMessage(supabase, queue.messageId);
      expect(earlyRelease.status).toBe("blocked_not_due");
      expect(getMockMessageLog()).toHaveLength(providerCallsAfterDefer);

      const { data: earlyRow } = await supabase
        .from("messages")
        .select("status, scheduled_for, metadata")
        .eq("id", queue.messageId)
        .single();
      expect(earlyRow?.status).toBe("queued");
      expect(earlyRow?.metadata).toMatchObject({
        providerRetry: {
          attempts: 1,
        },
      });

      await supabase
        .from("messages")
        .update({
          body: "Recovered provider send Mel with BMH.",
          scheduled_for: new Date(Date.now() - 1000).toISOString(),
        })
        .eq("id", queue.messageId);

      const retryRelease = await releaseQueuedMessage(supabase, queue.messageId);
      expect(retryRelease.status).toBe("sent");

      const { data: sentRow } = await supabase
        .from("messages")
        .select("status, failed_at, error_message")
        .eq("id", queue.messageId)
        .single();
      expect(sentRow?.status).toBe("sent");
      expect(sentRow?.failed_at).toBeNull();
      expect(sentRow?.error_message).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("release holds transient provider retries when the campaign is paused during the provider attempt", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-06-14T18:00:00Z"));
    try {
      const { contactId, propertyId } = await seed({ withConsent: true });
      const { data: campaign } = await supabase
        .from("campaigns")
        .insert({
          org_id: "00000000-0000-0000-0000-000000000bbb",
          name: `Paused Retry Campaign ${crypto.randomUUID()}`,
        })
        .select("id")
        .single();
      const queue = await sendSmsToContact(supabase, {
        origin: "manual",
        contactId,
        propertyId,
        body: "FAIL-RATE_LIMIT: defer this queued campaign message Mel with BMH.",
        queueOnly: true,
        scheduledFor: new Date(Date.now() - 1000),
        campaignId: campaign!.id,
      });
      expect(queue.status).toBe("queued");
      if (queue.status !== "queued") return;

      await supabase
        .from("campaigns")
        .update({ status: "paused" })
        .eq("id", campaign!.id);

      const release = await releaseQueuedMessage(supabase, queue.messageId);
      expect(release.status).toBe("blocked_campaign_paused");

      const { data: row } = await supabase
        .from("messages")
        .select("status, scheduled_for, metadata")
        .eq("id", queue.messageId)
        .single();
      expect(row?.status).toBe("paused");
      expect(row?.scheduled_for).toBeNull();
      expect(row?.metadata).toMatchObject({
        campaignPause: {
          reason: "operator_pause",
        },
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("release terminal-fails transient provider errors after the retry cap", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-06-14T18:00:00Z"));
    try {
      const { contactId, propertyId } = await seed({ withConsent: true });
      const queue = await sendSmsToContact(supabase, {
        origin: "manual",
        contactId,
        propertyId,
        body: "FAIL-RATE_LIMIT: cap this queued message Mel with BMH.",
        queueOnly: true,
        metadata: {
          providerRetry: {
            attempts: 3,
          },
        },
      });
      expect(queue.status).toBe("queued");
      if (queue.status !== "queued") return;

      const release = await releaseQueuedMessage(supabase, queue.messageId);
      expect(release.status).toBe("provider_failed");

      const { data: row } = await supabase
        .from("messages")
        .select("status, failed_at, metadata, error_message")
        .eq("id", queue.messageId)
        .single();
      expect(row?.status).toBe("failed");
      expect(row?.failed_at).not.toBeNull();
      expect(row?.error_message).toMatch(/retry cap reached/i);
      expect(row?.metadata).toMatchObject({
        providerRetry: {
          attempts: 4,
          terminal: true,
        },
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("release terminal-fails hard provider rejections without retrying", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-06-14T18:00:00Z"));
    try {
      const { contactId, propertyId } = await seed({ withConsent: true });
      const queue = await sendSmsToContact(supabase, {
        origin: "manual",
        contactId,
        propertyId,
        body: "FAIL-CARRIER_BLOCK: do not retry this queued message Mel with BMH.",
        queueOnly: true,
      });
      expect(queue.status).toBe("queued");
      if (queue.status !== "queued") return;

      const release = await releaseQueuedMessage(supabase, queue.messageId);
      expect(release.status).toBe("provider_failed");

      const { data: row } = await supabase
        .from("messages")
        .select("status, failed_at, metadata, error_message")
        .eq("id", queue.messageId)
        .single();
      expect(row?.status).toBe("failed");
      expect(row?.failed_at).not.toBeNull();
      expect(row?.error_message).toMatch(/carrier blocked/i);
      expect(row?.metadata).toMatchObject({
        providerRetry: {
          attempts: 1,
          transient: false,
          terminal: true,
        },
      });
    } finally {
      vi.useRealTimers();
    }
  });

  // --------------------------------------------------------------------------
  // Release-time sender guard — dynamic sender selection (2026-07-01). The
  // mock provider supports listPurchasedNumbers, so every queued row with a
  // from_address goes through getSenderInventoryState before the provider.
  // --------------------------------------------------------------------------

  it("release sends a queued campaign message from the campaign's stored sender", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-06-08T18:00:00Z"));
    try {
      const { contactId, propertyId } = await seed({ withConsent: true });
      const { data: campaign } = await supabase
        .from("campaigns")
        .insert({
          org_id: "00000000-0000-0000-0000-000000000bbb",
          name: `Sender Guard Campaign ${crypto.randomUUID()}`,
          sender_provider: "mock",
          sender_number: MOCK_SENDER_SECONDARY,
        })
        .select("id")
        .single();

      const queue = await sendSmsToContact(supabase, {
        origin: "manual",
        contactId,
        propertyId,
        body: "queued from the campaign sender Mel with BMH.",
        from: MOCK_SENDER_SECONDARY,
        campaignId: campaign!.id,
        queueOnly: true,
      });
      expect(queue.status).toBe("queued");
      if (queue.status !== "queued") return;

      const release = await releaseQueuedMessage(supabase, queue.messageId);
      expect(release.status).toBe("sent");

      const { data: row } = await supabase
        .from("messages")
        .select("status, from_address")
        .eq("id", queue.messageId)
        .single();
      expect(row?.status).toBe("sent");
      expect(row?.from_address).toBe(MOCK_SENDER_SECONDARY);

      // The provider was actually invoked with from = the stored sender —
      // never an env default.
      const lastCall = getMockMessageLog().at(-1);
      expect(lastCall?.input.from).toBe(MOCK_SENDER_SECONDARY);
      expect(lastCall?.body).toBe("queued from the campaign sender Mel with BMH.");
    } finally {
      vi.useRealTimers();
    }
  });

  it("release fails a queued row whose sender is unknown to the approved mock inventory", async () => {
    const { contactId, propertyId } = await seed({ withConsent: true });
    const { data: queued } = await supabase
      .from("messages")
      .insert({
        channel: "sms",
        direction: "outbound",
        status: "queued",
        provider: "mock",
        contact_id: contactId,
        property_id: propertyId,
        from_address: "+15550009999",
        to_address: "+18165559999",
        body: "queued from an unapproved sender Mel with BMH.",
      })
      .select("id")
      .single();

    const callsBefore = getMockMessageLog().length;
    const release = await releaseQueuedMessage(supabase, queued!.id);
    expect(release.status).toBe("db_error");
    if (release.status === "db_error") {
      expect(release.error).toMatch(/approved mock sender inventory/i);
    }
    // No provider call happened.
    expect(getMockMessageLog()).toHaveLength(callsBefore);

    const { data: row } = await supabase
      .from("messages")
      .select("status, error_message")
      .eq("id", queued!.id)
      .single();
    expect(row?.status).toBe("failed");
    expect(row?.error_message).toMatch(/approved mock sender inventory/i);
  });

  it("release fails a queued row whose sender was soft-deactivated in the inventory", async () => {
    const { contactId, propertyId } = await seed({ withConsent: true });
    const queue = await sendSmsToContact(supabase, {
      origin: "manual",
      contactId,
      propertyId,
      body: "queued from a deactivated sender Mel with BMH.",
      from: MOCK_SENDER_SECONDARY,
      queueOnly: true,
    });
    expect(queue.status).toBe("queued");
    if (queue.status !== "queued") return;

    // Soft-deactivate the sender between queue and release (what a
    // catalog resync does when the number drops off the provider).
    const { error: deactivateError } = await supabase
      .from("provider_sender_numbers")
      .update({ status: "inactive" })
      .eq("provider", "mock")
      .eq("phone_e164", MOCK_SENDER_SECONDARY);
    expect(deactivateError).toBeNull();

    const release = await releaseQueuedMessage(supabase, queue.messageId);
    expect(release.status).toBe("db_error");
    if (release.status === "db_error") {
      expect(release.error).toMatch(/no longer active/i);
    }

    const { data: row } = await supabase
      .from("messages")
      .select("status, error_message")
      .eq("id", queue.messageId)
      .single();
    expect(row?.status).toBe("failed");
    expect(row?.error_message).toMatch(/no longer active/i);
  });

  it("release defers the row when the mock sender inventory is empty (never synced)", async () => {
    const { contactId, propertyId } = await seed({ withConsent: true });
    const queue = await sendSmsToContact(supabase, {
      origin: "manual",
      contactId,
      propertyId,
      body: "queued before the first catalog sync Mel with BMH.",
      queueOnly: true,
    });
    expect(queue.status).toBe("queued");
    if (queue.status !== "queued") return;

    // Simulate a never-synced org: drop every catalog row.
    const { error: deleteError } = await supabase
      .from("provider_sender_numbers")
      .delete()
      .eq("provider", "mock");
    expect(deleteError).toBeNull();

    const callsBefore = getMockMessageLog().length;
    const release = await releaseQueuedMessage(supabase, queue.messageId);
    expect(release.status).toBe("provider_deferred");
    if (release.status === "provider_deferred") {
      expect(release.error).toMatch(
        /no approved sender inventory has been synced/i,
      );
    }
    expect(getMockMessageLog()).toHaveLength(callsBefore);

    const { data: row } = await supabase
      .from("messages")
      .select("status, error_message, failed_at, scheduled_for")
      .eq("id", queue.messageId)
      .single();
    expect(row?.status).toBe("queued");
    expect(row?.error_message).toMatch(
      /no approved sender inventory has been synced/i,
    );
    expect(row?.failed_at).toBeNull();
    expect(row?.scheduled_for).toEqual(expect.any(String));
  });

  // --------------------------------------------------------------------------
  // STOP/DNC stays phone-level with multiple senders: opting out via ANY
  // sender suppresses the contact phone for every sender.
  // --------------------------------------------------------------------------

  it("phone-level STOP received on one sender blocks sends and releases from every sender", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-06-08T18:00:00Z"));
    try {
      const phone = "+18165551899";
      const { contactId, propertyId } = await seed({ phone, withConsent: true });
      const orgId = await getOrgId();

      // The contact has been messaged from BOTH senders.
      const primarySend = await sendSmsToContact(supabase, {
        origin: "manual",
        contactId,
        propertyId,
        body: "hello from the primary sender Mel with BMH.",
        from: MOCK_SENDER_PRIMARY,
      });
      expect(primarySend.status).toBe("sent");
      const secondarySend = await sendSmsToContact(supabase, {
        origin: "manual",
        contactId,
        propertyId,
        body: "hello from the secondary sender Mel with BMH.",
        from: MOCK_SENDER_SECONDARY,
      });
      expect(secondarySend.status).toBe("sent");

      // A queued follow-up from the secondary sender is already waiting.
      const queued = await sendSmsToContact(supabase, {
        origin: "manual",
        contactId,
        propertyId,
        body: "queued follow-up from secondary",
        from: MOCK_SENDER_SECONDARY,
        queueOnly: true,
        scheduledFor: new Date(Date.now() - 1000),
      });
      expect(queued.status).toBe("queued");
      if (queued.status !== "queued") return;

      // STOP arrives (conceptually on the primary sender's thread) —
      // the opt-out is keyed to the contact phone, not the sender.
      await applyPhoneLevelOptOut(supabase, {
        contactId,
        fromPhone: phone,
        orgId,
        source: "integration-test-multi-sender-stop",
        sourceDetail: { keyword: "stop", to: MOCK_SENDER_PRIMARY },
        occurredAt: new Date(),
        providerId: "mock",
        surface: "stop",
        idempotencyKey: `multi-sender-stop-${queued.messageId}`,
      });

      // New sends from EITHER sender are blocked.
      const primaryAfterStop = await sendSmsToContact(supabase, {
        origin: "manual",
        contactId,
        propertyId,
        body: "should never send (primary)",
        from: MOCK_SENDER_PRIMARY,
      });
      expect(primaryAfterStop.status).toBe("blocked_terminal_dispo");
      const secondaryAfterStop = await sendSmsToContact(supabase, {
        origin: "manual",
        contactId,
        propertyId,
        body: "should never queue (secondary)",
        from: MOCK_SENDER_SECONDARY,
        queueOnly: true,
      });
      expect(secondaryAfterStop.status).toBe("blocked_terminal_dispo");

      // The pre-existing queued row perma-fails at release.
      const release = await releaseQueuedMessage(supabase, queued.messageId);
      expect(release.status).toBe("blocked_terminal_dispo");
      const { data: row } = await supabase
        .from("messages")
        .select("status")
        .eq("id", queued.messageId)
        .single();
      expect(row?.status).toBe("failed");
    } finally {
      vi.useRealTimers();
    }
  });
});

// ----------------------------------------------------------------------------
// Established sender (SMS_ESTABLISHED_SENDER_ENABLED). The mock provider's env
// default is MOCK_SENDER_PRIMARY; MOCK_SENDER_SECONDARY plays the local number.
// ----------------------------------------------------------------------------
describe("established sender (integration)", () => {
  const SELLER = "+13175550101";
  const DEFAULT = MOCK_SENDER_PRIMARY;
  const LOCAL = MOCK_SENDER_SECONDARY;
  const IDENTITY_FREE = "Checking back on the house, any update?";
  const WITH_IDENTITY = "Hi, Mel with BMH checking back on the house.";
  const stickyThenDefault = {
    requireStickyFrom: true,
    allowDefaultFromWhenNoSticky: true,
  } as const;

  beforeEach(async () => {
    resetMockState();
    await resetTenantTables(supabase);
    await seedSenderCatalog(supabase, await getOrgId(), [DEFAULT, LOCAL]);
    process.env.SENDILLO_ORG_ID = await getOrgId();
    process.env.SMS_ESTABLISHED_SENDER_ENABLED = "true";
  });

  afterEach(() => {
    delete process.env.SMS_ESTABLISHED_SENDER_ENABLED;
    if (ORIGINAL_ENV.SENDILLO_ORG_ID === undefined) delete process.env.SENDILLO_ORG_ID;
    else process.env.SENDILLO_ORG_ID = ORIGINAL_ENV.SENDILLO_ORG_ID;
  });

  async function insertHistory(row: {
    from: string;
    status?: string;
    createdAt?: string;
    sentAt?: string | null;
    id?: string;
    orgId?: string;
    metadata?: { repSms: { actorUserId: string } };
  }): Promise<string> {
    const { data, error } = await supabase
      .from("messages")
      .insert({
        ...(row.id ? { id: row.id } : {}),
        org_id: row.orgId ?? (await getOrgId()),
        channel: "sms",
        direction: "outbound",
        status: row.status ?? "delivered",
        provider: "mock",
        from_address: row.from,
        to_address: SELLER,
        body: "synthetic history row",
        created_at: row.createdAt ?? "2026-07-01T15:00:00.000Z",
        sent_at: row.sentAt === undefined ? "2026-07-01T15:00:01.000Z" : row.sentAt,
        metadata: row.metadata ?? null,
      })
      .select("id")
      .single();
    expect(error).toBeNull();
    return data!.id;
  }

  const load = async () =>
    loadEstablishedSender(supabase, {
      orgId: await getOrgId(),
      providerId: "mock",
      toAddress: SELLER,
    });

  function expectIdentityRefusal(outcome: Awaited<ReturnType<typeof sendSmsToContact>>) {
    expect(outcome.status).toBe("db_error");
    if (outcome.status === "db_error") {
      expect(outcome.error).toMatch(/Opening SMS must identify the sender/i);
    }
  }

  it("I1: a rep row is not a candidate, a row without the repSms key is", async () => {
    await insertHistory({ from: LOCAL, metadata: { repSms: { actorUserId: "synthetic-rep" } } });
    expect(await load()).toEqual({ ok: true, sender: null });

    const id = await insertHistory({ from: DEFAULT, createdAt: "2026-06-01T15:00:00.000Z", sentAt: "2026-06-01T15:00:01.000Z" });
    expect(await load()).toEqual({
      ok: true,
      sender: { number: DEFAULT, evidenceId: id, tier: "E1", catalogStatus: "active" },
    });
  });

  it("I2: equal sent_at is broken by created_at, then by id", async () => {
    const sentAt = "2026-07-01T18:00:00.000Z";
    await insertHistory({ id: "ffffffff-0000-4000-8000-000000000001", from: DEFAULT, createdAt: "2026-07-01T14:00:00.000Z", sentAt });
    await insertHistory({ id: "11111111-0000-4000-8000-000000000001", from: LOCAL, createdAt: "2026-07-01T15:00:00.000Z", sentAt });
    expect(await load()).toMatchObject({ sender: { number: LOCAL, evidenceId: "11111111-0000-4000-8000-000000000001" } });

    await insertHistory({ id: "22222222-0000-4000-8000-000000000001", from: DEFAULT, createdAt: "2026-07-01T15:00:00.000Z", sentAt });
    expect(await load()).toMatchObject({ sender: { number: DEFAULT, evidenceId: "22222222-0000-4000-8000-000000000001" } });
  });

  it("I3: another org's rows to the same phone are not candidates", async () => {
    await seedTwoOrgs(supabase);
    await insertHistory({ from: LOCAL, orgId: TEST_ORG_B_ID });
    expect(await load()).toEqual({ ok: true, sender: null });
  });

  it("I5: delivered local opener + identity-free body: refused with the flag off, sent from the local number with it on", async () => {
    await withSafeSendWindow(async () => {
      const { contactId, propertyId } = await seed({ phone: SELLER, withConsent: true });
      const evidenceId = await insertHistory({ from: LOCAL });
      const send = (body: string, queueOnly: boolean) =>
        sendSmsToContact(supabase, { origin: "manual", contactId, propertyId, body, queueOnly, ...stickyThenDefault });

      process.env.SMS_ESTABLISHED_SENDER_ENABLED = "false";
      expectIdentityRefusal(await send(IDENTITY_FREE, false));
      expectIdentityRefusal(await send(IDENTITY_FREE, true));
      expect(getMockMessageLog()).toHaveLength(0);

      process.env.SMS_ESTABLISHED_SENDER_ENABLED = "true";
      const queued = await send(`${IDENTITY_FREE} (queued)`, true);
      expect(queued.status).toBe("queued");
      if (queued.status !== "queued") return;
      const { data: queuedRow } = await supabase
        .from("messages")
        .select("from_address, metadata")
        .eq("id", queued.messageId)
        .single();
      expect(queuedRow?.from_address).toBe(LOCAL);
      expect(queuedRow?.metadata).toMatchObject({
        sendOrigin: "manual",
        senderSource: "established",
        senderEvidenceId: evidenceId,
        senderEvidenceTier: "E1",
      });

      expect((await releaseQueuedMessage(supabase, queued.messageId)).status).toBe("sent");
      expect(getMockMessageLog().at(-1)?.input.from).toBe(LOCAL);

      expect((await send(IDENTITY_FREE, false)).status).toBe("sent");
      expect(getMockMessageLog().at(-1)?.input.from).toBe(LOCAL);
      expect(getMockMessageLog()).toHaveLength(2);
    });
  });

  it.each(["queued", "pending", "failed"])(
    "I6: a %s local opener selects the local number but does not weaken the identity rule",
    async (status) => {
      await withSafeSendWindow(async () => {
        const { contactId, propertyId } = await seed({ phone: SELLER, withConsent: true });
        await insertHistory({ from: LOCAL, status, sentAt: null });
        const send = (body: string, queueOnly: boolean) =>
          sendSmsToContact(supabase, { origin: "manual", contactId, propertyId, body, queueOnly, ...stickyThenDefault });

        expectIdentityRefusal(await send(IDENTITY_FREE, false));
        expectIdentityRefusal(await send(IDENTITY_FREE, true));
        const { data: stamped, error } = await supabase
          .from("messages")
          .insert({
            channel: "sms",
            direction: "outbound",
            status: "queued",
            provider: "mock",
            contact_id: contactId,
            property_id: propertyId,
            from_address: LOCAL,
            to_address: SELLER,
            body: IDENTITY_FREE,
          })
          .select("id")
          .single();
        expect(error).toBeNull();
        expectIdentityRefusal(await releaseQueuedMessage(supabase, stamped!.id));
        expect(getMockMessageLog()).toHaveLength(0);

        const queued = await send(`${WITH_IDENTITY} (queued)`, true);
        expect(queued.status).toBe("queued");
        if (queued.status !== "queued") return;
        expect((await releaseQueuedMessage(supabase, queued.messageId)).status).toBe("sent");
        expect(getMockMessageLog().at(-1)?.input.from).toBe(LOCAL);
      });
    },
  );

  it("I6: an identity-bearing body goes out immediately from the attempted local number", async () => {
    await withSafeSendWindow(async () => {
      const { contactId, propertyId } = await seed({ phone: SELLER, withConsent: true });
      await insertHistory({ from: LOCAL, status: "failed", sentAt: null });
      const outcome = await sendSmsToContact(supabase, {
        origin: "manual", contactId, propertyId, body: WITH_IDENTITY, ...stickyThenDefault,
      });
      expect(outcome.status).toBe("sent");
      expect(getMockMessageLog().at(-1)?.input.from).toBe(LOCAL);
    });
  });

  it.each([
    ["E1", "delivered"],
    ["E2", "failed"],
  ] as const)("I7: drip, Norma precall and reminder bodies against %s history", async (tier, status) => {
    await withSafeSendWindow(async () => {
      const { contactId, propertyId } = await seed({ phone: SELLER, withConsent: true });
      await insertHistory({ from: LOCAL, status, sentAt: status === "delivered" ? undefined : null });

      const drip = await sendSmsToContact(supabase, {
        origin: "automated",
        contactId,
        propertyId,
        body: IDENTITY_FREE,
        metadata: { generated_by: "sequence_tick" },
        ...stickyThenDefault,
      });
      const precall = await sendNormaPrecallSms(
        supabase,
        { id: crypto.randomUUID(), org_id: await getOrgId(), property_id: propertyId, contact_id: contactId, phone_e164: SELLER },
        { enabled: true },
      );
      const reminder = await sendSmsToContact(supabase, {
        origin: "manual",
        contactId,
        propertyId,
        body: buildSellerReminderBody(SELLER_REMINDER_COPY!, { firstName: "Integration", localTime: "3:00 PM" }),
        metadata: { kind: "seller_appointment_reminder" },
      });

      if (tier === "E1") {
        expect(drip.status).toBe("sent");
        expect(precall).toEqual({ status: "sent", detail: "sent" });
        expect(reminder.status).toBe("sent");
        expect(getMockMessageLog().map((entry) => entry.input.from)).toEqual([LOCAL, LOCAL, LOCAL]);
      } else {
        expectIdentityRefusal(drip);
        expect(precall).toEqual({ status: "failed", detail: "db_error" });
        expectIdentityRefusal(reminder);
        expect(getMockMessageLog()).toHaveLength(0);
      }
    });
  });
});
