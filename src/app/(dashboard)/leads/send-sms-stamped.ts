"use server";

import { resolveEffectiveHomeownerContactId } from "@/lib/leads/effective-homeowner";
import { assertNotTrainingTarget } from "@/lib/leads/training";
import { getCallerMembershipsOrThrow } from "@/lib/auth/memberships";
import { assertPropertyDncUnlocked } from "@/lib/dnc/property-lock";
import { errFromUnknown, ok, type Result } from "@/lib/errors/result";
import { reportError } from "@/lib/errors/report";
import { isEstablishedSenderEnabled } from "@/lib/messaging/established-sender";
import { resolveInboundStamp } from "@/lib/messaging/inbound-stamp";
import { dispatchRepSms, readRepSmsContext } from "@/lib/messaging/rep-sms";
import { sendSmsToContact } from "@/lib/messaging/send";
import type { SenderMode } from "@/lib/messaging/types";
import { createClient } from "@/lib/supabase/server";

import type { SendSmsPayload } from "./actions";

/**
 * `sendSmsFromLead` plus the reply-to stamp. Kept in its own file because
 * `leads/actions.ts` is frozen by CI; the send logic mirrors that action
 * exactly and only adds `inboundMessageId`, stamped as top-level
 * `metadata.inbound_message_id` after server-side validation (inbound, same
 * org, same property; otherwise silently dropped).
 *
 * `senderMode` "auto" (honoured only while SMS_ESTABLISHED_SENDER_ENABLED is
 * on) ignores `from` and resolves the number now: the one the seller last
 * texted, then the established one, then the provider default. Omitted or
 * "explicit" keeps `from` as the caller's choice.
 */
export async function sendSmsFromLeadStamped(
  propertyId: string,
  body: string,
  from?: string | null,
  queueOnly?: boolean,
  to?: string | null,
  inboundMessageId?: string | null,
  senderMode?: SenderMode,
): Promise<Result<SendSmsPayload>> {
  const trimmed = body.trim();
  if (!trimmed) {
    return {
      ok: false,
      error: { code: "EMPTY_BODY", message: "Message body is empty." },
    };
  }
  if (trimmed.length > 1600) {
    return {
      ok: false,
      error: {
        code: "BODY_TOO_LONG",
        message: `Message is ${trimmed.length} characters — cap is 1600.`,
      },
    };
  }
  if (senderMode === "explicit" && !from?.trim()) {
    return {
      ok: false,
      error: { code: "SENDER_REQUIRED", message: "Choose a sending number." },
    };
  }

  try {
    const memberships = await getCallerMembershipsOrThrow();
    if (!memberships.length) throw new Error("Sign in to send a message.");
    if (memberships.some(m => m.acquisitions_enabled && m.role !== "owner")) {
      if (queueOnly) throw new Error("Rep texts must be sent immediately.");
      const context = await readRepSmsContext(propertyId);
      const sender = from ? context.senders.find(s => s.number === from) : context.senders.find(s => s.isDefault);
      if (!sender) throw new Error("Choose a texting number assigned to you.");
      return ok({ outcome: await dispatchRepSms({ propertyId, assignmentId: sender.id, body: trimmed, to, inboundMessageId }) });
    }
    const supabase = await createClient();
    await assertNotTrainingTarget(supabase, { propertyId });
    const unlocked = await assertPropertyDncUnlocked(supabase, propertyId);
    if (!unlocked.ok) return unlocked;

    const { data: property, error } = await supabase
      .from("properties")
      .select("id, org_id, homeowner_contact_id")
      .eq("id", propertyId)
      .maybeSingle();
    if (error) {
      return {
        ok: false,
        error: { code: "LEAD_FETCH_FAILED", message: error.message },
      };
    }
    if (!property) {
      return {
        ok: false,
        error: { code: "LEAD_NOT_FOUND", message: "Lead not found." },
      };
    }
    const homeownerContactId = await resolveEffectiveHomeownerContactId(supabase, {
      propertyId,
      homeownerContactId: property.homeowner_contact_id,
    });
    if (!homeownerContactId) {
      return {
        ok: false,
        error: {
          code: "NO_HOMEOWNER_CONTACT",
          message: "Lead has no homeowner contact linked — add one first.",
        },
      };
    }

    const inboundStamp = inboundMessageId
      ? await resolveInboundStamp(supabase, inboundMessageId, {
          orgId: property.org_id,
          propertyId,
        })
      : null;
    const automaticSender = senderMode === "auto" && isEstablishedSenderEnabled();
    // A captured id that fails validation is marked unresolved (not plainly
    // unstamped) so the classifier does not credit the text with replies that
    // arrived while it was being written.
    const metadata = {
      ...(inboundStamp
        ? { inbound_message_id: inboundStamp }
        : inboundMessageId
          ? { inbound_stamp_unresolved: true }
          : {}),
      ...(automaticSender ? { senderMode: "auto" } : {}),
    };
    const outcome = await sendSmsToContact(supabase, {
      origin: "manual",
      contactId: homeownerContactId,
      propertyId,
      body: trimmed,
      from: automaticSender ? undefined : (from ?? undefined),
      to: to ?? undefined,
      queueOnly: queueOnly ?? false,
      requireStickyFrom: true,
      ...(automaticSender ? { allowDefaultFromWhenNoSticky: true } : {}),
      ...(Object.keys(metadata).length > 0 ? { metadata } : {}),
    });
    return ok({ outcome });
  } catch (e) {
    reportError(e, {
      tags: { surface: "send_sms_from_lead_stamped" },
      extra: { propertyId },
    });
    return errFromUnknown(e, "SEND_SMS_FAILED");
  }
}
