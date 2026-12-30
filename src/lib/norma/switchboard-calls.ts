import "server-only";

/**
 * Norma's calls live in Switchboard, and Switchboard rewrites them after the
 * fact, so the lead page reads them live and stores nothing. Callers must have
 * already shown that the signed-in user can see the property.
 */

const TIMEOUT_MS = 2_000;
const MAX_CURSOR_LENGTH = 100;

const STATUSES = ["ended", "checking", "unconfirmed"] as const;
const RESULTS = [
  "transferred",
  "voicemail",
  "no_answer",
  "busy",
  "declined_transfer",
  "stop_requested",
  "wrong_number",
  "unknown",
  "abandoned_transfer",
  "closer_unavailable",
  "failed",
] as const;

export type NormaCall = {
  id: string;
  at: string;
  status: (typeof STATUSES)[number];
  result: (typeof RESULTS)[number] | null;
  transferred: boolean;
  can_try_recording: boolean;
};

export type NormaCallsResult =
  /** Not configured: the lead page shows nothing about Switchboard calls. */
  | { state: "off" }
  | { state: "ok"; calls: NormaCall[]; next: string | null }
  | { state: "error" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

const HEADER_SAFE_TOKEN = /^[\x21-\x7e]+$/;
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** A failure whose reason is a fixed word, safe to log. */
class ReadFailure extends Error {
  constructor(readonly reason: string) {
    super(reason);
    this.name = "ReadFailure";
  }
}

function readConfig(): { url: string; token: string } | null {
  const url = process.env.SWITCHBOARD_NORMA_CALLS_URL?.trim();
  const token = process.env.SWITCHBOARD_NORMA_CALLS_TOKEN?.trim();
  return url && token ? { url, token } : null;
}

/** Never throws: a Switchboard problem must not take the lead page down. */
export async function fetchNormaCalls(
  propertyId: string,
  cursor: string | null = null,
): Promise<NormaCallsResult> {
  const config = readConfig();
  if (!config) return { state: "off" };
  try {
    // A token with a line break or odd character makes fetch throw an error
    // that quotes the whole header, so it is refused before any request.
    if (!HEADER_SAFE_TOKEN.test(config.token)) throw new ReadFailure("token_not_header_safe");
    const url = new URL(config.url);
    if (url.protocol !== "https:" && !LOCAL_HOSTS.has(url.hostname))
      throw new ReadFailure("url_not_https");
    url.searchParams.set("property", propertyId);
    if (cursor) url.searchParams.set("before", cursor);
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${config.token}` },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) throw new ReadFailure(`http_${response.status}`);
    return { state: "ok", ...parseBody(await response.json()) };
  } catch (error) {
    // Fixed reasons only, never error.message: a runtime error can quote the
    // request, token included.
    console.error("[norma] Switchboard calls read failed", {
      reason:
        error instanceof ReadFailure
          ? error.reason
          : error instanceof Error
            ? error.name
            : "unknown",
    });
    return { state: "error" };
  }
}

/** Origin for "Listen" links. Safe to send to the browser; the token is not. */
export function normaRecordingOrigin(): string | null {
  const config = readConfig();
  if (!config) return null;
  try {
    const { origin, protocol } = new URL(config.url);
    return protocol === "https:" || protocol === "http:" ? origin : null;
  } catch {
    return null;
  }
}

/** Cursors are opaque: hand them back unchanged, never build one from a call. */
export function isNormaCallsCursor(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= MAX_CURSOR_LENGTH;
}

function parseBody(body: unknown): { calls: NormaCall[]; next: string | null } {
  if (!isRecord(body) || !Array.isArray(body.calls)) throw malformed("body");
  const { next } = body;
  if (next !== null && !isNormaCallsCursor(next)) throw malformed("next");
  return { calls: body.calls.map(parseCall), next };
}

function parseCall(value: unknown): NormaCall {
  if (!isRecord(value)) throw malformed("call");
  const { id, at, status, result, transferred, can_try_recording } = value;
  if (typeof id !== "string" || !UUID.test(id)) throw malformed("id");
  if (typeof at !== "string" || !ISO_INSTANT.test(at) || Number.isNaN(Date.parse(at)))
    throw malformed("at");
  if (!isOneOf(STATUSES, status)) throw malformed("status");
  if (result !== null && !isOneOf(RESULTS, result)) throw malformed("result");
  if (typeof transferred !== "boolean") throw malformed("transferred");
  if (typeof can_try_recording !== "boolean") throw malformed("can_try_recording");
  return { id, at, status, result, transferred, can_try_recording };
}

function malformed(field: string): Error {
  return new ReadFailure(`unexpected_${field}`);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isOneOf<T extends string>(allowed: readonly T[], value: unknown): value is T {
  return (allowed as readonly unknown[]).includes(value);
}
