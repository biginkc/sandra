"use client";

import { useRef, useState, useTransition } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  NORMA_CALL_LISTEN,
  NORMA_CALL_TRANSFERRED_MARKER,
  NORMA_CALLS_LOAD_ERROR,
  NORMA_CALLS_SHOW_OLDER,
  normaCallLine,
} from "@/lib/norma/switchboard-call-labels";
import type { NormaCall, NormaCallsResult } from "@/lib/norma/switchboard-calls";
import { OPERATOR_TIME_ZONE } from "@/lib/messages/message-metrics";

import { loadOlderNormaCalls } from "./norma-calls-actions";

const OFF: NormaCallsResult = { state: "off" };

type Page = {
  source: NormaCallsResult;
  calls: NormaCall[];
  next: string | null;
  failed: boolean;
};

function firstPage(source: NormaCallsResult): Page {
  return source.state === "ok"
    ? { source, calls: source.calls, next: source.next, failed: false }
    : { source, calls: [], next: null, failed: source.state === "error" };
}

export function useNormaCalls(propertyId: string, initial: NormaCallsResult = OFF) {
  const [page, setPage] = useState(() => firstPage(initial));
  const [pending, startTransition] = useTransition();
  const loadingFor = useRef<NormaCallsResult | null>(null);

  // A new server snapshot replaces everything loaded on top of the last one.
  if (page.source !== initial) setPage(firstPage(initial));

  const loadOlder = () => {
    const cursor = page.next;
    if (loadingFor.current === initial || !cursor) return;
    loadingFor.current = initial;
    startTransition(async () => {
      const result = await loadOlderNormaCalls(propertyId, cursor).catch(
        (): NormaCallsResult => ({ state: "error" }),
      );
      if (loadingFor.current === initial) loadingFor.current = null;
      setPage((previous) => {
        // An older page for a snapshot that is gone is dropped.
        if (previous.source !== initial) return previous;
        return result.state === "ok"
          ? {
              ...previous,
              calls: mergeById(previous.calls, result.calls),
              next: result.next,
              failed: false,
            }
          : { ...previous, failed: true };
      });
    });
  };

  const { calls, next, failed } = page;
  return { calls, next, failed, pending, loadOlder };
}

function mergeById(loaded: NormaCall[], older: NormaCall[]): NormaCall[] {
  const seen = new Set(loaded.map((call) => call.id));
  return [...loaded, ...older.filter((call) => !seen.has(call.id))];
}

/** The load-error line and the older-page button, shared by both lead views. */
export function NormaCallsFooter({
  failed,
  next,
  pending,
  loadOlder,
}: Pick<ReturnType<typeof useNormaCalls>, "failed" | "next" | "pending" | "loadOlder">) {
  return (
    <>
      {failed ? (
        <p className="text-muted-foreground mt-3 text-xs" data-testid="norma-calls-error">
          {NORMA_CALLS_LOAD_ERROR}
        </p>
      ) : null}
      {next ? (
        <Button
          type="button"
          variant="outline"
          disabled={pending}
          onClick={loadOlder}
          className="mt-3 min-h-11"
        >
          {NORMA_CALLS_SHOW_OLDER}
        </Button>
      ) : null}
    </>
  );
}

const CALL_TIME = new Intl.DateTimeFormat("en-US", {
  timeZone: OPERATOR_TIME_ZONE,
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

export function NormaCallCard({
  call,
  recordingOrigin,
}: {
  call: NormaCall;
  recordingOrigin: string | null;
}) {
  return (
    <article
      className="border-border/70 bg-background min-w-0 max-w-[560px] rounded-xl border p-3 text-sm"
      data-testid="lead-norma-call"
      data-status={call.status}
    >
      <div className="flex flex-wrap items-center gap-2">
        <p className="font-semibold">{normaCallLine(call)}</p>
        {/* The line already says it when the transfer is the result. */}
        {call.transferred && call.result !== "transferred" ? (
          <Badge variant="secondary">{NORMA_CALL_TRANSFERRED_MARKER}</Badge>
        ) : null}
        <time className="text-muted-foreground text-xs" dateTime={call.at}>
          {CALL_TIME.format(new Date(call.at))}
        </time>
        {call.can_try_recording && recordingOrigin ? (
          <a
            href={`${recordingOrigin}/api/norma/recording?attempt=${encodeURIComponent(call.id)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="text-xs underline"
          >
            {NORMA_CALL_LISTEN}
          </a>
        ) : null}
      </div>
    </article>
  );
}

/** Same calls, on their own, for the locked do-not-call view. Read-only. */
export function LockedNormaCalls({
  propertyId,
  initial,
  recordingOrigin,
}: {
  propertyId: string;
  initial: NormaCallsResult;
  recordingOrigin: string | null;
}) {
  const { calls, ...footer } = useNormaCalls(propertyId, initial);
  if (calls.length === 0 && !footer.failed && !footer.next) return null;
  return (
    <section data-testid="locked-norma-calls">
      <ul className="space-y-3">
        {calls.map((call) => (
          <li key={call.id}>
            <NormaCallCard call={call} recordingOrigin={recordingOrigin} />
          </li>
        ))}
      </ul>
      <NormaCallsFooter {...footer} />
    </section>
  );
}
