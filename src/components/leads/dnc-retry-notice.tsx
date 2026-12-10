"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";

import { setOutreachDispo } from "@/app/(dashboard)/messages/dispo-actions";

/** Shown on locked views when a Do not call save did not finish. */
export function DncRetryNotice({ propertyId }: { propertyId: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function retry() {
    startTransition(async () => {
      const result = await setOutreachDispo(propertyId, "dnc");
      if (result.ok) {
        toast.success("Do not call finished");
      } else {
        toast.error(result.error);
      }
      router.refresh();
    });
  }

  return (
    <div
      role="alert"
      className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-stone-800"
      data-testid="dnc-retry-notice"
    >
      <p className="font-bold">Do not call did not finish</p>
      <p className="mt-1">Texts or drips may not be stopped yet. Try again.</p>
      <button
        type="button"
        onClick={retry}
        disabled={pending}
        className="mt-2 font-semibold text-teal-800 underline disabled:opacity-60"
        data-testid="dnc-retry"
      >
        Finish Do not call
      </button>
    </div>
  );
}
