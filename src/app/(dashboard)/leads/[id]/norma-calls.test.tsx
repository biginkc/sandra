import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { NormaCall, NormaCallsResult } from "@/lib/norma/switchboard-calls";

const { loadOlderNormaCalls } = vi.hoisted(() => ({ loadOlderNormaCalls: vi.fn() }));
vi.mock("./norma-calls-actions", () => ({ loadOlderNormaCalls }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({}) }));
vi.mock("./messages-thread", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./messages-thread")>()),
  useLeadMessages: ({ initial }: { initial: unknown }) => initial,
}));
vi.mock("./notes-feed", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./notes-feed")>()),
  useLeadNotes: ({ initial }: { initial: unknown }) => ({ notes: initial, authorEmails: {} }),
}));
vi.mock("./lead-call-summary", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./lead-call-summary")>()),
  useLeadCallRows: ({ initialRows }: { initialRows: unknown }) => initialRows,
}));
vi.mock("./lead-events", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./lead-events")>()),
  useLeadEvents: ({ initial }: { initial: unknown }) => ({ events: initial, reconciled: true }),
}));

import { LeadActivityTimeline } from "./lead-activity";
import { LockedNormaCalls, NormaCallCard } from "./norma-calls";

const call = (id: string, extra: Partial<NormaCall> = {}): NormaCall => ({
  id,
  at: "2026-12-10T15:00:00Z",
  status: "ended",
  result: "voicemail",
  transferred: false,
  can_try_recording: false,
  ...extra,
});

const none: never[] = [];
const noEmails = {};
const timeline = (initialNormaCalls?: NormaCallsResult, propertyId = "property-1") => (
  <LeadActivityTimeline
    propertyId={propertyId}
    contactId={null}
    initialMessages={none}
    initialNotes={none}
    initialCalls={none}
    initialEvents={none}
    messageError={null}
    noteError={null}
    callError={null}
    eventError={null}
    authorEmails={noEmails}
    currentUserId={null}
    currentUserEmail={null}
    jitterHost=""
    initialNormaCalls={initialNormaCalls}
    normaRecordingOrigin="https://switchboard.test"
  />
);

beforeEach(() => loadOlderNormaCalls.mockReset());

describe("<NormaCallCard />", () => {
  it("shows the result, the time, and nothing else for a plain call", () => {
    render(<NormaCallCard call={call("a")} recordingOrigin="https://switchboard.test" />);
    expect(screen.getByText("Norma called — voicemail")).toBeInTheDocument();
    expect(screen.getByText("Dec 10, 2026, 9:00 AM")).toHaveAttribute(
      "dateTime",
      "2026-12-10T15:00:00Z",
    );
    expect(screen.queryByText("Transferred to you")).not.toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("marks a transfer even when the result says something else", () => {
    render(
      <NormaCallCard
        call={call("a", { result: "wrong_number", transferred: true })}
        recordingOrigin={null}
      />,
    );
    expect(screen.getByText("Norma called — wrong number")).toBeInTheDocument();
    expect(screen.getByText("Transferred to you")).toBeInTheDocument();
  });

  it("does not repeat the transfer when the line already says it", () => {
    render(
      <NormaCallCard
        call={call("a", { result: "transferred", transferred: true })}
        recordingOrigin={null}
      />,
    );
    expect(screen.getByText("Norma called — transferred to you")).toBeInTheDocument();
    expect(screen.queryByText("Transferred to you")).not.toBeInTheDocument();
  });

  it("opens the recording in Switchboard in a new tab", () => {
    render(
      <NormaCallCard
        call={call("a b", { can_try_recording: true })}
        recordingOrigin="https://switchboard.test"
      />,
    );
    const link = screen.getByRole("link", { name: "Listen" });
    expect(link).toHaveAttribute(
      "href",
      "https://switchboard.test/api/norma/recording?attempt=a%20b",
    );
    expect(link).toHaveAttribute("target", "_blank");
    expect(link.getAttribute("rel")).toContain("noopener");
  });

  it("has no Listen link without a Switchboard origin", () => {
    render(<NormaCallCard call={call("a", { can_try_recording: true })} recordingOrigin={null} />);
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });
});

describe("Norma calls in the timeline", () => {
  it.each([undefined, { state: "off" } as const])("adds nothing when off", (initial) => {
    render(timeline(initial));
    expect(screen.getByText(/No messages, notes, calls, or activity yet/)).toBeInTheDocument();
    expect(screen.queryByText(/Norma/)).not.toBeInTheDocument();
  });

  it("says so in one line when they could not be loaded", () => {
    render(timeline({ state: "error" }));
    expect(screen.getByText("Norma calls could not be loaded")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("loads older pages once each and drops the incomplete divider at the end", async () => {
    const first: NormaCallsResult = { state: "ok", calls: [call("a")], next: "cursor-1" };
    loadOlderNormaCalls.mockResolvedValue({
      state: "ok",
      calls: [
        call("a"),
        call("b", { at: "2026-12-09T15:00:00Z", result: "no_answer" }),
      ],
      next: null,
    });
    render(timeline(first));
    expect(screen.getByTestId("lead-activity-trust-floor")).toBeInTheDocument();
    const button = screen.getByRole("button", { name: "Show older Norma calls" });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(await screen.findByText("Norma called — no answer")).toBeInTheDocument();
    expect(loadOlderNormaCalls).toHaveBeenCalledTimes(1);
    expect(loadOlderNormaCalls).toHaveBeenCalledWith("property-1", "cursor-1");
    expect(screen.getAllByTestId("lead-norma-call")).toHaveLength(2);
    expect(screen.queryByTestId("lead-activity-trust-floor")).not.toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it.each([
    ["answers with an error", () => Promise.resolve({ state: "error" })],
    ["rejects", () => Promise.reject(new Error("offline"))],
  ])("keeps loaded calls and lets the user try again when the action %s", async (_name, answer) => {
    const first: NormaCallsResult = { state: "ok", calls: [call("a")], next: "cursor-1" };
    loadOlderNormaCalls.mockImplementationOnce(answer);
    render(timeline(first));
    fireEvent.click(screen.getByRole("button", { name: "Show older Norma calls" }));
    expect(await screen.findByText("Norma calls could not be loaded")).toBeInTheDocument();
    expect(screen.getByText("Norma called — voicemail")).toBeInTheDocument();

    loadOlderNormaCalls.mockResolvedValue({ state: "ok", calls: [], next: null });
    const button = screen.getByRole("button", { name: "Show older Norma calls" });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    await waitFor(() =>
      expect(screen.queryByText("Norma calls could not be loaded")).not.toBeInTheDocument(),
    );
  });

  it("drops an older page that arrives after the lead changed", async () => {
    let finish!: (value: NormaCallsResult) => void;
    loadOlderNormaCalls.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const view = render(timeline({ state: "ok", calls: [call("a")], next: "cursor-1" }));
    fireEvent.click(screen.getByRole("button", { name: "Show older Norma calls" }));
    view.rerender(timeline({ state: "ok", calls: [], next: null }, "property-2"));
    await act(async () => finish({ state: "ok", calls: [call("b")], next: null }));
    expect(screen.queryByTestId("lead-norma-call")).not.toBeInTheDocument();
  });
});

describe("<LockedNormaCalls />", () => {
  it("can page back through history and shows the error line", async () => {
    loadOlderNormaCalls.mockResolvedValue({ state: "error" });
    const first: NormaCallsResult = { state: "ok", calls: [call("a")], next: "cursor-1" };
    render(<LockedNormaCalls propertyId="property-1" initial={first} recordingOrigin={null} />);
    fireEvent.click(screen.getByRole("button", { name: "Show older Norma calls" }));
    expect(await screen.findByText("Norma calls could not be loaded")).toBeInTheDocument();
    expect(screen.getByText("Norma called — voicemail")).toBeInTheDocument();
  });

  it("renders nothing when there are no calls", () => {
    const { container } = render(
      <LockedNormaCalls
        propertyId="property-1"
        initial={{ state: "ok", calls: [], next: null }}
        recordingOrigin={null}
      />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
