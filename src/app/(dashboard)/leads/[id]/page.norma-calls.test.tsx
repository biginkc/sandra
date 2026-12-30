import { readFileSync } from "node:fs";
import path from "node:path";

import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { createClient, fetchMock, lookup } = vi.hoisted(() => ({
  createClient: vi.fn(),
  fetchMock: vi.fn(),
  lookup: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient }));
vi.mock("@/lib/auth/memberships", () => ({
  getCallerMemberships: vi.fn().mockResolvedValue([]),
  getCallerMembershipsOrThrow: vi.fn().mockResolvedValue([]),
}));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  notFound: () => {
    throw new Error("notFound");
  },
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
}));
vi.mock("../actions", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../actions")>()),
  getPropertyNeighbors: vi.fn().mockResolvedValue({ prevId: null, nextId: null }),
}));
vi.mock("@/lib/leads/dnc-suppression", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/leads/dnc-suppression")>()),
  isDncSuppressionIncomplete: vi.fn().mockResolvedValue(false),
}));

import LeadDetailPage from "./page";

const PROPERTY = "11111111-1111-4111-8111-111111111111";
const ATTEMPT = "22222222-2222-4222-8222-222222222222";
const lockedLead = {
  id: PROPERTY,
  org_id: "org-1",
  address: "1 Test St",
  city: "Testville",
  state: "MO",
  zip: "00000",
  status: "new_lead",
  is_dnc_locked: true,
  created_at: "2026-12-01T00:00:00Z",
  homeowner: { id: "contact-1", contact_type: "person", first_name: "Test", last_name: "Owner" },
};

function table() {
  const query: Record<string, unknown> = {};
  for (const method of ["select", "eq", "in", "is", "or", "not", "order", "limit"])
    query[method] = () => query;
  query.maybeSingle = lookup;
  query.then = (resolve: (value: unknown) => unknown) =>
    Promise.resolve({ data: [], error: null }).then(resolve);
  return query;
}

const load = () => LeadDetailPage({ params: Promise.resolve({ id: PROPERTY }) });

beforeEach(() => {
  vi.stubEnv("SWITCHBOARD_NORMA_CALLS_URL", "https://switchboard.test/api/norma/lead-calls");
  vi.stubEnv("SWITCHBOARD_NORMA_CALLS_TOKEN", "test-token");
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "error").mockImplementation(() => {});
  fetchMock.mockReset();
  lookup.mockReset();
  createClient.mockResolvedValue({ from: table });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("lead page and Switchboard", () => {
  it("never calls Switchboard when the property lookup is denied", async () => {
    lookup.mockResolvedValue({ data: null, error: { message: "denied", code: "42501" } });
    render(await load());
    expect(screen.getByText("Lead details did not load")).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("never calls Switchboard when the property is not found", async () => {
    lookup.mockResolvedValue({ data: null, error: null });
    await expect(load()).rejects.toThrow("notFound");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("lists Norma calls on a locked lead without unlocking anything", async () => {
    lookup.mockResolvedValue({ data: lockedLead, error: null });
    fetchMock.mockResolvedValue(
      Response.json({
        calls: [
          {
            id: ATTEMPT,
            at: "2026-12-10T15:00:00Z",
            status: "ended",
            result: "stop_requested",
            transferred: true,
            can_try_recording: true,
          },
        ],
        next: null,
      }),
    );
    const { container } = render(await load());
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("permanent-dnc-lock")).toBeInTheDocument();
    expect(screen.getByText("Norma called — asked not to call")).toBeInTheDocument();
    expect(screen.getByText("Transferred to you")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Listen" })).toHaveAttribute(
      "href",
      `https://switchboard.test/api/norma/recording?attempt=${ATTEMPT}`,
    );
    expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual([
      expect.stringMatching(/^Back to/),
    ]);
    expect(container.innerHTML).not.toContain("test-token");
  });

  it("leaves the locked view as it was when Switchboard is not configured", async () => {
    vi.stubEnv("SWITCHBOARD_NORMA_CALLS_TOKEN", "");
    lookup.mockResolvedValue({ data: lockedLead, error: null });
    render(await load());
    expect(screen.getByTestId("permanent-dnc-lock")).toBeInTheDocument();
    expect(screen.queryByTestId("locked-norma-calls")).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("starts the read before the other queries and hands it to the timeline", () => {
    const source = readFileSync(path.join(__dirname, "page.tsx"), "utf8");
    const start = source.indexOf("const normaCallsPromise = fetchNormaCalls(lead.id)");
    expect(start).toBeGreaterThan(source.indexOf("notFound();\n"));
    expect(start).toBeLessThan(source.indexOf("const coreReadsPromise"));
    expect(source.indexOf("await normaCallsPromise")).toBeGreaterThan(
      source.indexOf("await loadAfterReadAcknowledgement("),
    );
    expect(source).toContain("initialNormaCalls={initialNormaCalls}");
  });
});
