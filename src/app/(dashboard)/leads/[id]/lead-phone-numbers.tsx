"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { isMarkedMainPhone, mainPhoneErrorText } from "@/lib/leads/main-phone-shared";
import { formatPhoneDisplay } from "@/lib/phone-format";

import { setMainPhone } from "./main-phone-actions";

export type LeadPhoneSlot = { slot: 1 | 2 | 3; phone: string; type: string };

type Props = {
  propertyId: string;
  /** Saved homeowner numbers, in slot order; empty slots are left out. */
  numbers: LeadPhoneSlot[];
  /** contacts.main_phone_e164: the number a person marked as main, if any. */
  mainPhoneE164: string | null;
  disabled?: boolean;
  /** One plain sentence shown when the controls are off for a reason the person can act on. */
  disabledReason?: string;
};

const TYPE_LABEL: Record<string, string> = {
  mobile: "Mobile",
  landline: "Landline",
};

export function LeadPhoneNumbers({ propertyId, numbers, mainPhoneE164, disabled = false, disabledReason }: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [newNumber, setNewNumber] = useState("");
  const [replaceNumber, setReplaceNumber] = useState("");
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  const full = numbers.length >= 3;
  const busy = pending || disabled;

  function save(number: string, numberToReplace: string | null, after?: () => void) {
    if (busy) return;
    startTransition(async () => {
      let result;
      try {
        result = await setMainPhone(propertyId, number, numberToReplace);
      } catch {
        result = { ok: false, code: "error" } as const;
      }
      if (result.ok) {
        const text = !result.changed
          ? "That number is already the main number."
          : result.added
            ? "Number added and set as the main number."
            : "Main number changed.";
        setNotice({ tone: "success", text });
        toast.success(text);
        after?.();
        router.refresh();
      } else {
        const text = mainPhoneErrorText(result.code);
        setNotice({ tone: "error", text });
        toast.error(text);
        // The page may be out of date (a slot filled or freed): re-read it.
        if (result.code === "SLOTS_FULL" || result.code === "REPLACE_STALE" || result.code === "not_found") {
          router.refresh();
        }
      }
    });
  }

  function addNumber() {
    const typed = newNumber.trim();
    if (!typed) return;
    if (full && !replaceNumber) {
      setNotice({ tone: "error", text: mainPhoneErrorText("SLOTS_FULL") });
      return;
    }
    save(typed, full ? replaceNumber : null, () => {
      setNewNumber("");
      setReplaceNumber("");
    });
  }

  return (
    <div
      className="flex min-w-0 flex-col gap-2 border-b border-border/60 px-3 py-2"
      data-slot="lead-phone-numbers"
      data-testid="lead-phone-numbers"
    >
      <div className="text-muted-foreground text-xs font-medium">Phone numbers</div>
      {numbers.length === 0 ? (
        <p className="text-muted-foreground text-sm" data-testid="lead-phone-numbers-empty">
          No numbers saved.
        </p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {numbers.map((entry) => {
            const isMain = isMarkedMainPhone(entry.phone, mainPhoneE164);
            return (
              <li
                key={entry.slot}
                className="flex min-w-0 flex-wrap items-center justify-between gap-2"
                data-testid={`lead-phone-number-${entry.slot}`}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span className="font-mono text-sm break-all">{formatPhoneDisplay(entry.phone)}</span>
                  <span className="text-muted-foreground text-xs" data-testid={`lead-phone-type-${entry.slot}`}>
                    {TYPE_LABEL[entry.type] ?? "Type not checked"}
                  </span>
                </span>
                {isMain ? (
                  <Badge variant="secondary" data-testid="lead-main-number-badge">
                    Main number
                  </Badge>
                ) : (
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    disabled={busy}
                    onClick={() => save(entry.phone, null)}
                    data-testid={`lead-make-main-${entry.slot}`}
                  >
                    Make main number
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <form
        className="flex min-w-0 flex-col gap-1.5"
        onSubmit={(event) => {
          event.preventDefault();
          addNumber();
        }}
      >
        <div className="flex min-w-0 items-center gap-2">
          <Input
            type="tel"
            inputMode="tel"
            value={newNumber}
            onChange={(event) => setNewNumber(event.target.value)}
            placeholder="Number the seller gave"
            aria-label="New number"
            disabled={busy}
            maxLength={40}
            data-testid="lead-add-number-input"
          />
          <Button type="submit" size="sm" variant="outline" disabled={busy || !newNumber.trim()} data-testid="lead-add-number-submit">
            Add number
          </Button>
        </div>
        {full ? (
          <label className="flex min-w-0 flex-col gap-1 text-xs">
            <span className="text-muted-foreground">Three numbers are saved. Which one should this replace?</span>
            <select
              value={replaceNumber}
              onChange={(event) => setReplaceNumber(event.target.value)}
              required
              disabled={busy}
              className="border-input bg-background h-8 min-w-0 rounded-lg border px-2 text-sm"
              data-testid="lead-replace-number-select"
            >
              <option value="">Choose a number to replace</option>
              {numbers.map((entry) => (
                <option key={entry.slot} value={entry.phone}>
                  {formatPhoneDisplay(entry.phone)}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </form>

      {disabled && disabledReason ? (
        <p className="text-muted-foreground text-sm" data-testid="lead-phone-numbers-disabled-reason">
          {disabledReason}
        </p>
      ) : null}

      {notice ? (
        <p
          role={notice.tone === "error" ? "alert" : "status"}
          className={notice.tone === "error" ? "text-destructive text-sm" : "text-sm"}
          data-testid="lead-phone-numbers-notice"
        >
          {notice.text}
        </p>
      ) : null}
    </div>
  );
}
