import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { normaCallLine } from "./switchboard-call-labels";
import { fetchNormaCalls, normaRecordingOrigin } from "./switchboard-calls";

const PROPERTY = "11111111-1111-4111-8111-111111111111";
const ATTEMPT = "22222222-2222-4222-8222-222222222222";
const call = {
  id: ATTEMPT,
  at: "2026-12-10T15:00:00.123456Z",
  status: "ended",
  result: "voicemail",
  transferred: false,
  can_try_recording: true,
};
const fetchMock = vi.fn();

beforeEach(() => {
  vi.stubEnv("SWITCHBOARD_NORMA_CALLS_URL", "https://switchboard.test/api/norma/lead-calls");
  vi.stubEnv("SWITCHBOARD_NORMA_CALLS_TOKEN", "test-token");
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "error").mockImplementation(() => {});
  fetchMock.mockReset();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const answer = (body: unknown, status = 200) =>
  fetchMock.mockResolvedValue(new Response(JSON.stringify(body), { status }));

describe("fetchNormaCalls", () => {
  it.each(["SWITCHBOARD_NORMA_CALLS_URL", "SWITCHBOARD_NORMA_CALLS_TOKEN"])(
    "is off and silent when %s is unset",
    async (name) => {
      vi.stubEnv(name, "");
      expect(await fetchNormaCalls(PROPERTY)).toEqual({ state: "off" });
      expect(normaRecordingOrigin()).toBeNull();
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it("asks for one property with the bearer token, uncached", async () => {
    answer({ calls: [call], next: null });
    expect(await fetchNormaCalls(PROPERTY)).toEqual({ state: "ok", calls: [call], next: null });
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe(
      `https://switchboard.test/api/norma/lead-calls?property=${PROPERTY}`,
    );
    expect(init).toMatchObject({
      headers: { Authorization: "Bearer test-token" },
      cache: "no-store",
    });
  });

  it("sends the cursor back exactly as received", async () => {
    const cursor = `2026-12-05T15:00:00.123450Z,${ATTEMPT}`;
    answer({ calls: [], next: cursor });
    expect(await fetchNormaCalls(PROPERTY, cursor)).toMatchObject({ next: cursor });
    expect(new URL(fetchMock.mock.calls[0][0]).searchParams.get("before")).toBe(cursor);
  });

  it("keeps only the agreed fields", async () => {
    answer({ calls: [{ ...call, phone: "+15550100000" }], next: null });
    expect(await fetchNormaCalls(PROPERTY)).toEqual({ state: "ok", calls: [call], next: null });
  });

  it("gives up after two seconds", async () => {
    const timeout = vi
      .spyOn(AbortSignal, "timeout")
      .mockReturnValue(AbortSignal.abort(new DOMException("timed out", "TimeoutError")));
    fetchMock.mockImplementation(async (_url, init: RequestInit) => init.signal?.throwIfAborted());
    expect(await fetchNormaCalls(PROPERTY)).toEqual({ state: "error" });
    expect(timeout).toHaveBeenCalledWith(2_000);
    expect(fetchMock.mock.calls[0][1].signal).toBe(timeout.mock.results[0].value);
  });

  it.each([401, 400, 500, 503])("reports an error on HTTP %i", async (status) => {
    answer({ calls: [], next: null }, status);
    expect(await fetchNormaCalls(PROPERTY)).toEqual({ state: "error" });
  });

  it("reports an error, and never logs the token, when the request fails", async () => {
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));
    expect(await fetchNormaCalls(PROPERTY)).toEqual({ state: "error" });
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain("test-token");
  });

  it("never logs a token that fetch would refuse as a header", async () => {
    vi.stubEnv("SWITCHBOARD_NORMA_CALLS_TOKEN", "test\ntoken-secret");
    // Builds real headers, so a bad value throws the way fetch does.
    fetchMock.mockImplementation(async (_url, init: RequestInit) => {
      new Headers(init.headers);
      return new Response(JSON.stringify({ calls: [], next: null }));
    });
    expect(await fetchNormaCalls(PROPERTY)).toEqual({ state: "error" });
    expect(fetchMock).not.toHaveBeenCalled();
    const logged = JSON.stringify(vi.mocked(console.error).mock.calls);
    expect(logged).not.toContain("token-secret");
    expect(logged).toContain("token_not_header_safe");
  });

  it("logs only the error name when fetch itself throws", async () => {
    fetchMock.mockRejectedValue(new TypeError('Headers.append: "Bearer test-token" is invalid'));
    expect(await fetchNormaCalls(PROPERTY)).toEqual({ state: "error" });
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain("test-token");
  });

  it("refuses to send the token over plain http, except to this machine", async () => {
    vi.stubEnv("SWITCHBOARD_NORMA_CALLS_URL", "http://switchboard.test/api/norma/lead-calls");
    expect(await fetchNormaCalls(PROPERTY)).toEqual({ state: "error" });
    expect(fetchMock).not.toHaveBeenCalled();
    vi.stubEnv("SWITCHBOARD_NORMA_CALLS_URL", "http://localhost:3000/api/norma/lead-calls");
    answer({ calls: [], next: null });
    expect(await fetchNormaCalls(PROPERTY)).toEqual({ state: "ok", calls: [], next: null });
  });

  it("reports an error when the configured URL is unusable", async () => {
    vi.stubEnv("SWITCHBOARD_NORMA_CALLS_URL", "not a url");
    expect(await fetchNormaCalls(PROPERTY)).toEqual({ state: "error" });
    expect(normaRecordingOrigin()).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reports an error when the body is not JSON", async () => {
    fetchMock.mockResolvedValue(new Response("<html>"));
    expect(await fetchNormaCalls(PROPERTY)).toEqual({ state: "error" });
  });

  it.each([
    ["null body", null],
    ["no calls", { next: null }],
    ["missing next", { calls: [] }],
    ["empty next", { calls: [], next: "" }],
    ["oversized next", { calls: [], next: "x".repeat(101) }],
    ["null call", { calls: [null], next: null }],
    ["bad id", { calls: [{ ...call, id: "7" }], next: null }],
    ["bad time", { calls: [{ ...call, at: "yesterday" }], next: null }],
    ["impossible time", { calls: [{ ...call, at: "2026-13-40T99:00:00Z" }], next: null }],
    ["unknown status", { calls: [{ ...call, status: "live" }], next: null }],
    ["unknown result", { calls: [{ ...call, result: "sold" }], next: null }],
    ["missing result", { calls: [{ ...call, result: undefined }], next: null }],
    ["non-boolean transferred", { calls: [{ ...call, transferred: "yes" }], next: null }],
    ["non-boolean recording", { calls: [{ ...call, can_try_recording: 1 }], next: null }],
  ])("rejects a malformed body: %s", async (_name, body) => {
    answer(body);
    expect(await fetchNormaCalls(PROPERTY)).toEqual({ state: "error" });
  });
});

it("exposes only the origin for recording links", () => {
  expect(normaRecordingOrigin()).toBe("https://switchboard.test");
});

it.each([
  ["transferred", "Norma called — transferred to you"],
  ["abandoned_transfer", "Norma called — seller said yes, hung up during transfer"],
  ["closer_unavailable", "Norma called — seller said yes, transfer not answered"],
  ["voicemail", "Norma called — voicemail"],
  ["no_answer", "Norma called — no answer"],
  ["busy", "Norma called — no answer"],
  ["declined_transfer", "Norma called — bad time"],
  ["stop_requested", "Norma called — asked not to call"],
  ["wrong_number", "Norma called — wrong number"],
  ["unknown", "Norma called — result unknown"],
  ["failed", "Norma call failed"],
  [null, "Norma called — result unknown"],
] as const)("labels an ended call with result %s", (result, line) => {
  expect(normaCallLine({ status: "ended", result })).toBe(line);
});

it("labels calls whose result is not known yet", () => {
  expect(normaCallLine({ status: "checking", result: null })).toBe(
    "Norma called — result not in yet",
  );
  expect(normaCallLine({ status: "unconfirmed", result: null })).toBe(
    "Norma may have called — not confirmed",
  );
});
