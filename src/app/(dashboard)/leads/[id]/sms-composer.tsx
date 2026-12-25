"use client";

import { MessageSquareIcon } from "lucide-react";
import { formatPhoneDisplay } from "@/lib/phone-format";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { callAction } from "@/lib/errors/call-action";
import type { AutomaticSender, DialpadFromOption } from "@/lib/messaging/types";

import { listFromNumbers } from "../actions";
import { sendSmsFromLeadStamped } from "../send-sms-stamped";

type TemplatePick = {
  id: string;
  name: string;
  body: string;
};

type Props = {
  propertyId: string;
  homeownerContactId: string | null;
  homeownerPhone: string | null;
  homeownerName: string | null;
  preferredFromNumber?: string | null;
  /** When set, an untouched picker lets the server pick the number at submit time; this is only what to show. */
  automaticSender?: AutomaticSender | null;
  templates?: TemplatePick[];
};

function threadSenderOption(number: string): DialpadFromOption {
  return { number, ownerName: "Thread sender", ownerType: "thread", status: "thread" };
}

export function SmsComposer({
  propertyId,
  homeownerContactId,
  homeownerPhone,
  homeownerName,
  preferredFromNumber = null,
  automaticSender = null,
  templates = [],
}: Props) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [body, setBody] = useState("");
  const [selectedTemplateId, setSelectedTemplateId] = useState("");
  const [pending, startTransition] = useTransition();
  const [fromOptions, setFromOptions] = useState<DialpadFromOption[]>([]);
  const [fromNumber, setFromNumber] = useState<string>(preferredFromNumber ?? "");
  // Only a number the operator picked is an explicit choice.
  const [fromPicked, setFromPicked] = useState(false);
  const usesAutomaticSender = automaticSender !== null && !fromPicked;
  const automaticNumber =
    automaticSender?.state === "auto" ? automaticSender.number : "";
  const shownFrom = usesAutomaticSender ? automaticNumber : fromNumber;
  const shownOptions =
    automaticNumber && !fromOptions.some((o) => o.number === automaticNumber)
      ? [threadSenderOption(automaticNumber), ...fromOptions]
      : fromOptions;
  const [loadingFroms, setLoadingFroms] = useState(false);
  // Do not offer a second send after the provider returned an ambiguous
  // result. Keep the draft mounted so the operator can inspect it while
  // reconciliation determines whether the first request was delivered.
  const [providerUnknown, setProviderUnknown] = useState(false);
  // React's pending state is asynchronous. This synchronous fence closes the
  // click/keyboard race before the first transition has rendered and remains
  // authoritative until the provider outcome (including provider_unknown)
  // has been handled.
  const sendInFlight = useRef(false);

  const loadFromOptions = () => {
    if (fromOptions.length > 0 || loadingFroms) return;
    setLoadingFroms(true);
    listFromNumbers()
      .then((result) => {
        if (result.ok) {
          // Dialpad rejects sending from "available" (unassigned) numbers
          // with a 400 — hide them from the picker so we can't pick a
          // dud. Keep user + office + group numbers.
          const sendable = result.data.filter(
            (o) => o.status !== "available",
          );
          const options = !automaticSender && preferredFromNumber &&
            !sendable.some((o) => o.number === preferredFromNumber)
              ? [
                  threadSenderOption(preferredFromNumber),
                  ...sendable,
                ]
              : sendable;
          setFromOptions(options);
          if (!automaticSender && sendable.length > 0 && !fromNumber) {
            setFromNumber(sendable[0].number);
          }
        } else {
          toast.error("Could not load phone numbers", {
            description: result.error.message,
          });
        }
      })
      .finally(() => setLoadingFroms(false));
  };

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (nextOpen) {
      loadFromOptions();
    }
  };

  const disabled = !homeownerContactId || !homeownerPhone;
  const disabledReason = !homeownerContactId
    ? "No homeowner contact linked to this lead."
    : !homeownerPhone
      ? "Homeowner has no phone number."
      : null;

  const length = body.length;
  const tooLong = length > 1600;

  const sendOrQueue = (queueOnly: boolean) => {
    if (sendInFlight.current) return;
    if (disabled || providerUnknown || pending || length === 0 || tooLong) return;
    sendInFlight.current = true;
    startTransition(async () => {
      try {
        const result = await callAction(
          automaticSender
            ? sendSmsFromLeadStamped(
                propertyId,
                body,
                usesAutomaticSender ? null : fromNumber,
                queueOnly,
                homeownerPhone,
                null,
                usesAutomaticSender ? "auto" : "explicit",
              )
            : sendSmsFromLeadStamped(propertyId, body, fromNumber || null, queueOnly, homeownerPhone),
          { fallbackMessage: queueOnly ? "Queue failed" : "SMS send failed" },
        );
        if (!result.ok) return;

        const { outcome } = result.data;
        switch (outcome.status) {
          case "sent":
            toast.success("Message sent", {
              description: `Delivered to ${formatPhoneDisplay(homeownerPhone)}.`,
            });
            setBody("");
            setOpen(false);
            router.refresh();
            break;
          case "queued":
            toast.success("Queued", {
              description: "Release it from the Messages page.",
            });
            setBody("");
            setOpen(false);
            router.refresh();
            break;
          case "blocked_no_consent":
            toast.error("Blocked: no consent", {
              description: outcome.reason,
            });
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
          case "blocked_automated_suppressed":
            toast.warning("Skipped", { description: outcome.reason });
            break;
          case "blocked_provider_off":
            toast.error("Messaging disabled", { description: outcome.reason });
            break;
          case "blocked_no_approved_sender":
            toast.error("No approved sender", { description: outcome.reason });
            break;
          case "provider_failed":
            toast.error("Provider error", { description: outcome.error });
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
            toast.error("Database error", { description: outcome.error });
            break;
        }
      } finally {
        sendInFlight.current = false;
      }
    });
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger
        render={
          <Button variant="outline" size="sm" disabled={disabled} aria-label="Send SMS">
            <MessageSquareIcon className="size-3.5" />
            <span>Send SMS</span>
          </Button>
        }
      />
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Send SMS</DialogTitle>
          <DialogDescription>
            {disabled ? (
              disabledReason
            ) : (
              <>
                To <span className="font-medium">{homeownerName ?? formatPhoneDisplay(homeownerPhone)}</span>{" "}
                at <span className="font-mono text-xs">{formatPhoneDisplay(homeownerPhone)}</span>
              </>
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-2">
          <Label htmlFor="sms-from">Send from</Label>
          <select
            id="sms-from"
            className="border-input bg-transparent rounded-md border px-3 py-2 text-sm shadow-sm focus-visible:ring-1 focus-visible:outline-none"
            value={shownFrom}
            onChange={(e) => {
              setFromNumber(e.target.value);
              setFromPicked(e.target.value !== "");
            }}
            disabled={loadingFroms || pending || providerUnknown}
          >
            {loadingFroms && <option value="">Loading numbers…</option>}
            {!loadingFroms && shownOptions.length === 0 && (
              <option value="">No numbers found — check SMS provider config</option>
            )}
            {/* Without a blank entry the browser would show the first number as if it were selected. */}
            {automaticSender && !loadingFroms && shownOptions.length > 0 && !shownFrom && (
              <option value="">—</option>
            )}
            {shownOptions.map((o) => (
              <option key={o.number} value={o.number}>
                {formatPhoneDisplay(o.number)} · {o.ownerName}
                {o.status !== "user" && o.status !== "office"
                  ? ` (${o.status})`
                  : ""}
              </option>
            ))}
          </select>
        </div>

        {templates.length > 0 && (
          <div className="flex flex-col gap-2">
            <Label htmlFor="sms-template">Template</Label>
            <select
              id="sms-template"
              className="border-input bg-transparent rounded-md border px-3 py-2 text-sm shadow-sm focus-visible:ring-1 focus-visible:outline-none"
              value={selectedTemplateId}
              onChange={(e) => {
                const id = e.target.value;
                if (!id) return;
                const tpl = templates.find((t) => t.id === id);
                if (tpl) setBody(tpl.body);
                setSelectedTemplateId("");
              }}
              disabled={disabled || pending || providerUnknown}
            >
              <option value="">Select a template…</option>
              {templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="flex flex-col gap-2">
          <Label htmlFor="sms-body">Message</Label>
          <textarea
            id="sms-body"
            className="border-input placeholder:text-muted-foreground focus-visible:ring-ring min-h-[120px] rounded-md border bg-transparent px-3 py-2 text-sm shadow-sm focus-visible:ring-1 focus-visible:outline-none"
            placeholder="Type your message…"
            value={body}
            onChange={(e) => setBody(e.target.value)}
            onKeyDown={(e) => {
              // Cmd/Ctrl + Enter sends now, matching the inline composer and
              // guarding keyboard activation with the same synchronous lock
              // as the footer buttons.
              if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                e.preventDefault();
                sendOrQueue(false);
              }
            }}
            disabled={disabled || pending || providerUnknown}
            maxLength={2000}
          />
          <div className="flex items-center justify-end text-xs">
            <span className={tooLong ? "text-destructive" : "text-muted-foreground"}>
              {length} / 1600
            </span>
          </div>
        </div>

        {providerUnknown && (
          <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800" role="status" aria-live="polite">
            Send pending reconciliation. Your draft is preserved; review the
            thread before retrying.
          </p>
        )}

        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => setOpen(false)}
            disabled={pending}
          >
            Cancel
          </Button>
          <Button
            variant="outline"
            onClick={() => sendOrQueue(true)}
            disabled={disabled || providerUnknown || pending || length === 0 || tooLong}
          >
            {pending ? "Working…" : "Queue"}
          </Button>
          <Button
            onClick={() => sendOrQueue(false)}
            disabled={disabled || providerUnknown || pending || length === 0 || tooLong}
          >
            {pending ? "Sending…" : "Send now"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
