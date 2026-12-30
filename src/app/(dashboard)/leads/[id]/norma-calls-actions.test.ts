import { beforeEach, expect, it, vi } from "vitest";

const { fetchNormaCalls, createClient, maybeSingle, eq } = vi.hoisted(() => ({
  fetchNormaCalls: vi.fn(),
  createClient: vi.fn(),
  maybeSingle: vi.fn(),
  eq: vi.fn(),
}));
vi.mock("@/lib/norma/switchboard-calls", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/norma/switchboard-calls")>()),
  fetchNormaCalls,
}));
vi.mock("@/lib/supabase/server", () => ({ createClient }));

import { loadOlderNormaCalls } from "./norma-calls-actions";

beforeEach(() => {
  vi.resetAllMocks();
  eq.mockReturnValue({ maybeSingle });
  createClient.mockResolvedValue({ from: () => ({ select: () => ({ eq }) }) });
  fetchNormaCalls.mockResolvedValue({ state: "ok", calls: [], next: null });
});

it("fetches the next page once the caller's session can read the property", async () => {
  maybeSingle.mockResolvedValue({ data: { id: "property-1" }, error: null });
  expect(await loadOlderNormaCalls("property-1", "cursor")).toEqual({
    state: "ok",
    calls: [],
    next: null,
  });
  expect(eq).toHaveBeenCalledWith("id", "property-1");
  expect(fetchNormaCalls).toHaveBeenCalledWith("property-1", "cursor");
});

it.each([
  ["not found or hidden by RLS", { data: null, error: null }],
  ["denied", { data: null, error: { message: "permission denied", code: "42501" } }],
])("never calls Switchboard when the property is %s", async (_name, result) => {
  maybeSingle.mockResolvedValue(result);
  expect(await loadOlderNormaCalls("property-1", "cursor")).toEqual({ state: "error" });
  expect(fetchNormaCalls).not.toHaveBeenCalled();
});

it("never calls Switchboard when the session cannot be read", async () => {
  createClient.mockRejectedValue(new Error("no session"));
  expect(await loadOlderNormaCalls("property-1", "cursor")).toEqual({ state: "error" });
  expect(fetchNormaCalls).not.toHaveBeenCalled();
});

it.each(["", "x".repeat(101), null as unknown as string])(
  "refuses an unusable cursor",
  async (cursor) => {
    expect(await loadOlderNormaCalls("property-1", cursor)).toEqual({ state: "error" });
    expect(createClient).not.toHaveBeenCalled();
  },
);
