"use client";

import { SendIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";

import { callAction } from "@/lib/errors/call-action";
import type { AutomaticSender } from "@/lib/messaging/types";
import { formatPhoneDisplay } from "@/lib/phone-format";
import { renderTemplate } from "@/lib/templates/render";
import { type TemplateRow } from "@/app/(dashboard)/templates/actions";
import { TemplatePicker } from "@/app/(dashboard)/templates/template-picker";

import { loadLeadVars } from "../load-lead-vars";
import { sendSmsFromLeadStamped } from "../send-sms-stamped";

type Props = {
  propertyId: string;
  /** Falsy when the lead has no homeowner contact yet — disables the box. */
  homeownerContactId: string | null;
  /** Falsy when the homeowner has no usable SMS phone — disables + explains. */
  homeownerPhone: string | null;
  /** Optional saved contact phone that matches the open Messages thread. */
  replyToPhone?: string | null;
  preferredFromNumber?: string | null;
  /** When set, the server picks the number at submit time and this is only what to show. */
  automaticSender?: AutomaticSender | null;
  phoneUnavailableMessage?: string;
  /** Prevents sending while Messages refreshes the authoritative SMS route. */
  routeRefreshPending?: boolean;
  /** Keeps draft state mounted while a parent safety restriction hides UI. */
  suspended?: boolean;
  /** Compact adjacent action rendered with the send-safety explanation. */
  footerAction?: React.ReactNode;
  onSent?: (messageId: string) => void;
  onPendingChange?: (pending: boolean) => void;
  /** Newest inbound message currently shown in the thread; frozen while a draft is open. */
  inboundMessageId?: string | null;
  sendAction?: (body: string, to: string | null, inboundMessageId?: string | null) => ReturnType<typeof sendSmsFromLeadStamped>;
};

/**
 * Inline reply box under the SMS thread. Sends via the existing
 * `sendSmsFromLeadStamped` server action (`sendSmsFromLead` plus the reply stamp) — same TCPA + quiet-hours guardrails
 * as the modal composer. Kept intentionally minimal: no from-number
 * picker here; it replies from the business number the seller most
 * recently texted. The modal composer handles explicit sender changes.
 */
export function InlineReply({
  propertyId,
  homeownerContactId,
  homeownerPhone,
  replyToPhone = null,
  preferredFromNumber = null,
  automaticSender = null,
  phoneUnavailableMessage,
  routeRefreshPending = false,
  suspended = false,
  footerAction,
  onSent,
  inboundMessageId = null,
  sendAction,
  onPendingChange,
}: Props) {
  const router = useRouter();
  const [body, setBody] = useState("");
  const [pending, startTransition] = useTransition();
  // An accepted request without a durable provider receipt is not safe to
  // resend from this composer. Keep the exact draft visible while the
  // provider reconciliation path determines whether it was delivered.
  const [providerUnknown, setProviderUnknown] = useState(false);
  // Tracks the most recent template selection so a slower in-flight
  // `loadLeadVars` for an earlier click can't overwrite the body the user
  // just picked (WR-04). Hooks must run before the early-return for the
  // disabled state, so this lives at the top of the component body.
  const templateRequestToken = useRef(0);
  const sendInFlight = useRef(false);
  // The reply stamp is the newest inbound shown when this draft was started.
  // Follow the prop only while there is no draft and nothing in flight, so a
  // reply arriving mid-composition stays unhandled instead of being claimed.
  const stampedInbound = useRef<string | null>(inboundMessageId);
  useEffect(() => {
    if (body.length === 0 && !pending) stampedInbound.current = inboundMessageId;
  }, [body, pending, inboundMessageId]);
  const fromNumber = automaticSender
    ? automaticSender.state === "auto"
      ? automaticSender.number
      : null
    : preferredFromNumber;

  const disabled = !homeownerContactId || !homeownerPhone;
  const disabledReason = !homeownerContactId
    ? "No homeowner contact on this lead — can't reply yet."
    : !homeownerPhone
      ? (phoneUnavailableMessage ??
        "Homeowner has no phone number — add one before replying.")
      : null;

  const length = body.length;
  const tooLong = length > 1600;
  const canSend =
    !disabled &&
    !providerUnknown &&
    length > 0 &&
    !tooLong &&
    !pending &&
    !routeRefreshPending;
  const effectiveToPhone = replyToPhone ?? homeownerPhone;

  const send = () => {
    if (!canSend || sendInFlight.current) return;
    sendInFlight.current = true;
    onPendingChange?.(true);
    const submittedBody = body;
    const submittedInbound = stampedInbound.current;
    startTransition(async () => {
      try {
      const result = await callAction(
        sendAction ? sendAction(submittedBody, effectiveToPhone, submittedInbound) : sendSmsFromLeadStamped(
          propertyId,
          submittedBody,
          automaticSender ? null : fromNumber,
          false,
          effectiveToPhone,
          submittedInbound,
          ...(automaticSender ? (["auto"] as const) : []),
        ),
        {
          fallbackMessage: "Send not confirmed",
          unexpectedErrorDescription:
            "Sandra lost the send result. Check the thread before retrying to avoid a duplicate message.",
        },
      );
      if (!result.ok) return;

      const { outcome } = result.data;
      switch (outcome.status) {
        case "sent":
          toast.success("Message sent", {
            description: `Sent to ${formatPhoneDisplay(effectiveToPhone)}.`,
          });
          setBody(current => current === submittedBody ? "" : current);
          if (onSent) onSent(outcome.messageId);
          else router.refresh();
          break;
        case "queued":
          // queueOnly=false makes this an invalid action contract. Preserve
          // the draft so the operator can inspect Outbox before retrying.
          toast.error("Send did not complete", {
            description:
              "The server queued this reply unexpectedly. Review Outbox before retrying.",
          });
          break;
        case "blocked_no_consent":
          toast.error("Blocked: no consent", { description: outcome.reason });
          break;
        case "blocked_quiet_hours":
          toast.warning("Blocked: quiet hours", {
            description: outcome.reason,
          });
          break;
        case "blocked_no_phone":
          toast.error("Blocked: no phone", { description: outcome.reason });
          break;
        case "blocked_landline":
        case "blocked_terminal_dispo":
          toast.warning("Skipped", { description: outcome.reason });
          break;
        case "blocked_provider_off":
          toast.error("Messaging disabled", { description: outcome.reason });
          break;
        case "blocked_no_approved_sender":
          toast.error("No approved sender", { description: outcome.reason });
          break;
        case "provider_failed":
          toast.error("Send not confirmed", {
            description: `${outcome.error} Check the thread before retrying to avoid a duplicate message.`,
          });
          break;
        case "provider_unknown":
          setProviderUnknown(true);
          toast.warning("Send pending reconciliation", {
            description:
              "The messaging provider did not provide a definitive receipt. Your draft is preserved. Review the thread before retrying to avoid a duplicate message.",
          });
          break;
        case "contact_not_found":
        case "property_not_found":
          toast.error("Lead not found");
          break;
        case "db_error":
          toast.error("Send not confirmed", {
            description: `${outcome.error} Check the thread before retrying to avoid a duplicate message.`,
          });
          break;
      }
      } finally {
        sendInFlight.current = false;
        onPendingChange?.(false);
      }
    });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // Cmd/Ctrl + Enter sends — matches Slack / Linear convention.
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      send();
    }
  };

  // Returning null does not unmount this component, so its draft survives a
  // temporary route/safety restriction without exposing a send control.
  if (suspended) return null;

  if (disabled) {
    return (
      <div className="border-[#e5e1df] text-[#78716c] rounded-xl border border-dashed p-3 text-center text-xs">
        {disabledReason}
      </div>
    );
  }

  const handleTemplateSelect = (template: TemplateRow) => {
    // WR-03: protect a non-empty draft from being silently clobbered.
    // VAs who click "Templates" to peek expect a confirmation, not data
    // loss. Empty draft = no prompt.
    if (
      body.trim().length > 0 &&
      !window.confirm("Replace your draft with this template?")
    ) {
      return;
    }

    const requestId = ++templateRequestToken.current;
    // Try to interpolate with lead data; fall back to raw content.
    // Stale-resolution guard (WR-04): only apply this fetch's result if
    // it's still the latest click. Two quick clicks → two in-flight
    // requests; the second click bumps the token so the first one's
    // resolution is dropped on the floor.
    loadLeadVars(propertyId).then((result) => {
      if (requestId !== templateRequestToken.current) return;
      if (result.ok) {
        setBody(renderTemplate(template.content, result.data));
      } else {
        setBody(template.content);
      }
    });
  };

  const formattedFrom = formatPhoneDisplay(fromNumber);
  const formattedTo = formatPhoneDisplay(effectiveToPhone);

  return (
    <div className="flex flex-col gap-2" data-testid="inline-reply">
      <div className="rounded-[14px] border border-[#e5e1df] bg-[#fdfcfb] px-3.5 py-3 transition-colors focus-within:border-[#111827]">
        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Type your reply…  (⌘/Ctrl + Enter to send)"
          aria-label="Reply to this lead"
          disabled={pending || providerUnknown}
          maxLength={2000}
          rows={2}
          className="min-h-[52px] w-full resize-none border-none bg-transparent text-[14px] focus:ring-0 focus:outline-none placeholder:text-[#a8a29e]"
        />
        <div className="mt-2 flex flex-col gap-3 border-t border-[#e5e1df]/60 pt-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 flex-wrap items-center gap-3 text-[#78716c]">
            <span className="text-[11px] font-medium flex items-center gap-1.5 min-w-0">
              <span className="shrink-0">From:</span>
              <span className="text-[#1c1917] font-bold tabular-nums truncate">
                {formattedFrom ?? "—"}
              </span>
            </span>
            <span className="text-[11px] font-medium flex items-center gap-1.5 min-w-0">
              <span className="shrink-0">To:</span>
              <span className="text-[#1c1917] font-bold tabular-nums truncate">
                {formattedTo ?? "—"}
              </span>
            </span>
            <TemplatePicker onSelect={handleTemplateSelect} />
            <span
              className={`shrink-0 text-[10px] tabular-nums ${
                tooLong ? "text-red-600" : "text-[#a8a29e]"
              }`}
            >
              {length} / 1600
            </span>
          </div>
          <button
            type="button"
            onClick={send}
            disabled={!canSend}
            aria-label="Send reply"
            data-testid="inline-reply-send"
            className="inline-flex min-h-9 w-full shrink-0 items-center justify-center gap-2 rounded-full bg-primary px-5 py-2 text-[12px] font-bold text-primary-foreground transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
          >
            {pending ? "Sending…" : "Send SMS"}
            <SendIcon className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-start gap-2 px-2">
        {providerUnknown && (
          <p
            className="col-span-2 text-[10px] leading-relaxed text-amber-700"
            role="status"
            aria-live="polite"
          >
            Send pending reconciliation. Your draft is preserved; review the
            thread before retrying.
          </p>
        )}
        <p className="text-[10px] leading-relaxed text-[#a8a29e]">
          Sends immediately after Sandra checks current contact restrictions and
          quiet hours.
        </p>
        {footerAction}
      </div>
    </div>
  );
}
