import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { beforeEach, describe, it, expect, vi } from "vitest";

import { DialpadCallContext } from "@/components/dialpad/dialpad-call-context";
import { InboxDetail } from "./inbox-detail";
import { outboundStatusClearsDripReply, type InboxDetail as InboxDetailData } from "./inbox-detail-data";
import { sendSmsFromLeadStamped as sendSmsFromLead } from "../leads/send-sms-stamped";
import type { Database } from "@/lib/supabase/types";

type MessageRow = Database["public"]["Tables"]["messages"]["Row"];

// In-test holder for the most recent router-replace destination so the
// ESC-closes-and-clears-?thread test can assert on the URL the panel
// would push.
const replaceCalls: string[] = [];
const refreshCalls: number[] = [];
const pushCalls: string[] = [];
let navigationSearch = "";
const setOutreachDispoMock = vi.hoisted(() => vi.fn());
const setInboxDispoAndStartDripMock = vi.hoisted(() => vi.fn());
const listDripChoicesMock = vi.hoisted(() => vi.fn());
const startDripForLeadsMock = vi.hoisted(() => vi.fn());
const changeDripActionMock = vi.hoisted(() => vi.fn());
const moveMessageThreadToLeadMock = vi.hoisted(() => vi.fn());
const confirmAiDispositionReviewMock = vi.hoisted(() => vi.fn());
const supabaseMock = vi.hoisted(() => {
  const subscriptions: Array<{
    type: string;
    filter: Record<string, unknown>;
    callback: (payload: { new: MessageRow }) => void;
  }> = [];
  const channel = {
    on: vi.fn(
      (
        type: string,
        filter: Record<string, unknown>,
        callback: (payload: { new: MessageRow }) => void,
      ) => {
        subscriptions.push({ type, filter, callback });
        return channel;
      },
    ),
    subscribe: vi.fn(() => channel),
  };
  return {
    subscriptions,
    client: {
      auth: {
        getSession: vi.fn(async () => ({ data: { session: null } })),
      },
      realtime: {
        setAuth: vi.fn(),
      },
      channel: vi.fn(() => channel),
      removeChannel: vi.fn(),
    },
  };
});

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn((url: string) => {
      pushCalls.push(url);
    }),
    replace: vi.fn((url: string) => {
      replaceCalls.push(url);
    }),
    refresh: vi.fn(() => {
      refreshCalls.push(Date.now());
    }),
    back: vi.fn(),
    forward: vi.fn(),
    prefetch: vi.fn(),
  }),
  useSearchParams: () => new URLSearchParams(navigationSearch),
  usePathname: () => "/messages",
}));

vi.mock("./dispo-actions", () => ({
  confirmAiDispositionReview: confirmAiDispositionReviewMock,
  setOutreachDispo: setOutreachDispoMock,
  setInboxDispoAndStartDrip: setInboxDispoAndStartDripMock,
  moveMessageThreadToLead: moveMessageThreadToLeadMock,
}));
vi.mock("@/app/(dashboard)/sequences/actions", () => ({
  listDripChoices: listDripChoicesMock,
  startDripForLeads: startDripForLeadsMock,
  changeDripAction: changeDripActionMock,
}));

// Server-action modules ("use server" at top) cannot be imported in jsdom —
// they pull in next/server's `after` and the Supabase server client.
vi.mock("../leads/send-sms-stamped", () => ({ sendSmsFromLeadStamped: vi.fn() }));
vi.mock("../leads/actions", () => ({
  listFromNumbers: vi.fn(async () => ({ ok: true, data: [] })),
  sendSmsFromLead: vi.fn(),
  loadLeadVars: vi.fn(async () => ({ ok: true, data: {} })),
  listOrgUsers: vi.fn(async () => ({ ok: true, data: [] })),
  listPropertyOrgUsers: vi.fn(async () => ({ ok: true, data: [] })),
  updateLeadAssignee: vi.fn(),
}));

vi.mock("../templates/actions", () => ({
  listTemplates: vi.fn(async () => ({ ok: true, data: [] })),
}));

// MessagesThread + InboxThreadList both subscribe to Supabase Realtime on
// mount. Stub the browser client so the channel pipeline is a no-op.
const loadHousesMock = vi.hoisted(() => vi.fn<(ids: string[]) => Promise<Record<string, unknown>>>(async () => ({})));
vi.mock("@/lib/leads/homeowner-houses-action", () => ({
  loadHomeownerHousesAction: (ids: string[]) => loadHousesMock(ids),
}));

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => supabaseMock.client,
}));

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock("@/components/appointments/book-appointment-popover", () => ({
  BookAppointmentPopover: ({
    onBooked,
    triggerLabel,
  }: {
    onBooked: () => void;
    triggerLabel: string;
  }) => (
    <button data-testid="book-appointment" onClick={onBooked}>
      {triggerLabel}
    </button>
  ),
}));

function makeMessage(
  overrides: Partial<MessageRow> & {
    id: string;
    body: string;
    direction: "inbound" | "outbound";
  },
): MessageRow {
  return {
    id: overrides.id,
    body: overrides.body,
    direction: overrides.direction,
    status:
      overrides.status ??
      (overrides.direction === "inbound" ? "received" : "sent"),
    channel: "sms",
    contact_id: overrides.contact_id ?? "contact-1",
    property_id: overrides.property_id ?? "prop-1",
    conversation_id:
      overrides.conversation_id ??
      `conv-${overrides.contact_id ?? "contact-1"}`,
    from_address:
      overrides.from_address ??
      (overrides.direction === "inbound" ? "+15551234567" : "+18162804181"),
    to_address:
      overrides.to_address ??
      (overrides.direction === "inbound" ? "+18162804181" : "+15551234567"),
    created_at: overrides.created_at ?? "2026-04-29T12:00:00Z",
    read_at: overrides.read_at ?? null,
    metadata: overrides.metadata ?? null,
    // The schema has additional columns that are nullable for our
    // purposes — the cast keeps the test focused on what the panel
    // actually reads.
  } as MessageRow;
}

function makeData(
  overrides: Partial<InboxDetailData> & { contactId: string },
): InboxDetailData {
  const contactId = overrides.contactId;
  const propertyId = Object.hasOwn(overrides, "propertyId")
    ? overrides.propertyId!
    : "prop-1";
  return {
    threadId: overrides.threadId ?? `conv-${contactId}`,
    conversationId: overrides.conversationId ?? `conv-${contactId}`,
    contactId,
    contactName: overrides.contactName ?? "Panel Test",
    threadCustomerPhone: Object.hasOwn(overrides, "threadCustomerPhone")
      ? overrides.threadCustomerPhone!
      : "+15551234567",
    threadBusinessPhone: Object.hasOwn(overrides, "threadBusinessPhone")
      ? overrides.threadBusinessPhone!
      : "+18162804181",
    contactPhone: Object.hasOwn(overrides, "contactPhone")
      ? overrides.contactPhone!
      : "+15551234567",
    replyToPhone: Object.hasOwn(overrides, "replyToPhone")
      ? overrides.replyToPhone!
      : "+15551234567",
    replyToPhoneLineType: Object.hasOwn(overrides, "replyToPhoneLineType")
      ? overrides.replyToPhoneLineType!
      : "mobile",
    propertyId,
    propertyAddress: Object.hasOwn(overrides, "propertyAddress")
      ? overrides.propertyAddress!
      : "123 Main St, Albany, NY",
    homeownerContactId: Object.hasOwn(overrides, "homeownerContactId")
      ? overrides.homeownerContactId!
      : contactId,
    agentContactId: overrides.agentContactId ?? null,
    assigneeId: overrides.assigneeId ?? null,
    propertyStatus: overrides.propertyStatus ?? "prospect",
    outreachDispo: overrides.outreachDispo ?? null,
    aiDispositionReview: overrides.aiDispositionReview ?? null,
    contactDoNotContact: overrides.contactDoNotContact ?? false,
    contactSmsOptedOut: overrides.contactSmsOptedOut ?? false,
    smsConsentState: Object.hasOwn(overrides, "smsConsentState")
      ? overrides.smsConsentState!
      : "can_send_marketing",
    phoneSuppressed: Object.hasOwn(overrides, "phoneSuppressed")
      ? overrides.phoneSuppressed!
      : false,
    smsSafetyReadFailed: overrides.smsSafetyReadFailed ?? false,
    isDncLocked: overrides.isDncLocked ?? false,
    drip: overrides.drip ?? null,
    dripMessageLabels: overrides.dripMessageLabels ?? {},
    dripReplyMessageIds: overrides.dripReplyMessageIds ?? [],
    dripReplyLabels: overrides.dripReplyLabels ?? {},
    initialMessages: overrides.initialMessages ?? [],
  };
}

function expectSharedOutcomeControls({
  moveToLeadDisabled,
}: {
  moveToLeadDisabled: boolean;
}) {
  expect(screen.getByTestId("dispo-wrong-number")).toHaveTextContent(
    "Wrong number",
  );
  expect(screen.getByTestId("dispo-not-interested")).toBeInTheDocument();
  expect(screen.getByTestId("dispo-follow-up")).toHaveTextContent("Follow up");
  expect(screen.getByTestId("dispo-dnc")).toHaveTextContent("Do not call");
  expect(screen.getByTestId("dispo-dnc")).toBeEnabled();
  expect(screen.getByTestId("dispo-needs-sequence")).toHaveTextContent(
    "Needs drip",
  );
  expect(screen.getByTestId("dispo-more")).toBeInTheDocument();

  const moveToLead = screen.getByTestId("message-move-to-lead");
  if (moveToLeadDisabled) {
    expect(moveToLead).toBeDisabled();
  } else {
    expect(moveToLead).toBeEnabled();
  }
}

describe("<InboxDetail />", () => {
  beforeEach(() => {
    pushCalls.length = 0;
    vi.spyOn(window, "open").mockReturnValue(null);
    replaceCalls.length = 0;
    refreshCalls.length = 0;
    navigationSearch = "";
    setOutreachDispoMock.mockClear();
    changeDripActionMock.mockClear();
    moveMessageThreadToLeadMock.mockClear();
    confirmAiDispositionReviewMock.mockClear();
    setOutreachDispoMock.mockResolvedValue({ ok: true });
    setInboxDispoAndStartDripMock.mockResolvedValue({ ok: true, enrollment: { status: "enrolled", reason: "Enrolled" } });
    listDripChoicesMock.mockResolvedValue({ ok: true, data: [{ id: "s1", name: "Seller follow-up", textCount: 2, days: 3, firstSend: "Monday, Sep 28, 8:00 AM CDT" }] });
    startDripForLeadsMock.mockResolvedValue({ ok: true, data: { results: [{ propertyId: "prop-1", status: "enrolled", reason: "Enrolled" }] } });
    moveMessageThreadToLeadMock.mockResolvedValue({
      ok: true,
      alreadyQualified: false,
    });
    confirmAiDispositionReviewMock.mockResolvedValue({
      ok: true,
      status: "confirmed",
    });
    supabaseMock.subscriptions.length = 0;
    supabaseMock.client.channel.mockClear();
    supabaseMock.client.removeChannel.mockClear();
    supabaseMock.client.auth.getSession.mockClear();
    supabaseMock.client.realtime.setAuth.mockClear();
    vi.mocked(sendSmsFromLead).mockReset();
    vi.mocked(sendSmsFromLead).mockResolvedValue({
      ok: true,
      data: {
        outcome: {
          status: "sent",
          messageId: "sent-reply-1",
          externalId: "mock_sent-reply-1",
        },
      },
    } as Awaited<ReturnType<typeof sendSmsFromLead>>);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: vi.fn(async () => undefined),
      },
    });
  });

  it("renders the empty placeholder when no thread is selected (test 14 baseline)", () => {
    render(
      <InboxDetail data={null} assigneeEmails={{}} currentUserId="user-1" />,
    );
    expect(screen.getByTestId("inbox-detail-empty")).toBeInTheDocument();
    expect(screen.queryByTestId("inbox-detail-panel")).not.toBeInTheDocument();
  });

  it("renders the side panel with conversation bubbles (tests 14 + 15)", () => {
    const data = makeData({
      contactId: "contact-1",
      initialMessages: [
        makeMessage({
          id: "m1",
          body: "first outbound",
          direction: "outbound",
          created_at: "2026-04-29T11:30:00Z",
        }),
        makeMessage({
          id: "m2",
          body: "first inbound",
          direction: "inbound",
          created_at: "2026-04-29T11:40:00Z",
        }),
      ],
    });

    const { container } = render(
      <InboxDetail data={data} assigneeEmails={{}} currentUserId="user-1" />,
    );

    const panel = screen.getByTestId("inbox-detail-panel");
    expect(panel).toBeInTheDocument();
    expect(panel).toHaveTextContent("first outbound");
    expect(panel).toHaveTextContent("first inbound");

    // Outbound bubble uses bg-primary, inbound uses bg-muted.
    expect(container.querySelector(".bg-primary")).not.toBeNull();
    expect(container.querySelector(".bg-muted")).not.toBeNull();
  });

  it("ESC closes the panel by clearing ?thread (test 16)", async () => {
    replaceCalls.length = 0;
    refreshCalls.length = 0;

    const user = userEvent.setup();
    const data = makeData({
      contactId: "contact-esc",
      initialMessages: [
        makeMessage({
          id: "m1",
          body: "open me",
          direction: "inbound",
        }),
      ],
    });

    render(
      <InboxDetail data={data} assigneeEmails={{}} currentUserId="user-1" />,
    );

    expect(screen.getByTestId("inbox-detail-panel")).toBeInTheDocument();

    await user.keyboard("{Escape}");

    // The panel calls router.replace("/messages") (no query string left)
    // and router.refresh() to drop the side-panel data on the server
    // round-trip.
    expect(replaceCalls).toContain("/messages");
    expect(refreshCalls.length).toBeGreaterThan(0);
  });

  it("switching threads remounts MessagesThread with the new contact (test 17)", () => {
    const aData = makeData({
      contactId: "contact-a",
      contactName: "Contact A",
      initialMessages: [
        makeMessage({
          id: "ma",
          body: "hello from A",
          direction: "inbound",
          contact_id: "contact-a",
        }),
      ],
    });
    const bData = makeData({
      contactId: "contact-b",
      contactName: "Contact B",
      initialMessages: [
        makeMessage({
          id: "mb",
          body: "hello from B",
          direction: "inbound",
          contact_id: "contact-b",
        }),
      ],
    });

    const { rerender } = render(
      <InboxDetail data={aData} assigneeEmails={{}} currentUserId="user-1" />,
    );

    expect(screen.getByTestId("inbox-detail-panel")).toHaveTextContent(
      "hello from A",
    );

    rerender(
      <InboxDetail data={bData} assigneeEmails={{}} currentUserId="user-1" />,
    );

    const panel = screen.getByTestId("inbox-detail-panel");
    expect(panel).toHaveTextContent("hello from B");
    expect(panel).not.toHaveTextContent("hello from A");
  });

  it("switching threads for the same contact resets the inline reply draft", async () => {
    const user = userEvent.setup();
    const aData = makeData({
      contactId: "contact-a",
      propertyId: "prop-a",
      threadId: "conv-contact-a-prop-a",
      conversationId: "conv-contact-a-prop-a",
      initialMessages: [
        makeMessage({
          id: "ma",
          body: "hello from property A",
          direction: "inbound",
          contact_id: "contact-a",
          property_id: "prop-a",
        }),
      ],
    });
    const bData = makeData({
      contactId: "contact-a",
      propertyId: "prop-b",
      threadId: "conv-contact-a-prop-b",
      conversationId: "conv-contact-a-prop-b",
      initialMessages: [
        makeMessage({
          id: "mb",
          body: "hello from property B",
          direction: "inbound",
          contact_id: "contact-a",
          property_id: "prop-b",
        }),
      ],
    });

    const { rerender } = render(
      <InboxDetail data={aData} assigneeEmails={{}} currentUserId="user-1" />,
    );

    const textarea = screen.getByLabelText("Reply to this lead");
    await user.type(textarea, "draft for property A");
    expect(textarea).toHaveValue("draft for property A");

    rerender(
      <InboxDetail data={bData} assigneeEmails={{}} currentUserId="user-1" />,
    );

    expect(screen.getByLabelText("Reply to this lead")).toHaveValue("");
  });

  it("sends inline replies immediately to the same saved thread phone shown in Messages", async () => {
    const user = userEvent.setup();
    const data = makeData({
      contactId: "contact-reply-phone",
      propertyId: "prop-reply-phone",
      threadCustomerPhone: "+15550000002",
      contactPhone: "+15550000002",
      replyToPhone: "+15550000002",
      initialMessages: [],
    });

    render(
      <InboxDetail data={data} assigneeEmails={{}} currentUserId="user-1" />,
    );

    expect(screen.getByTestId("inline-reply")).toHaveTextContent(
      "(555) 000-0002",
    );
    expect(screen.getByTestId("inline-reply")).toHaveTextContent(
      "(816) 280-4181",
    );

    await user.type(screen.getByLabelText("Reply to this lead"), "Thanks");
    await user.click(screen.getByTestId("inline-reply-send"));

    await waitFor(() => {
      expect(sendSmsFromLead).toHaveBeenCalledWith(
        "prop-reply-phone",
        "Thanks",
        "+18162804181",
        false,
        "+15550000002",
        null,
      );
    });
    expect(screen.getByLabelText("Reply to this lead")).toHaveValue("");
    expect(toast.success).toHaveBeenCalledWith("Message sent", {
      description: "Sent to (555) 000-0002.",
    });
    expect(screen.getByRole("button", { name: "Insert template" })).toHaveClass(
      "min-h-11",
    );
  });

  it("does not claim success or clear the draft if immediate send unexpectedly queues", async () => {
    const user = userEvent.setup();
    vi.mocked(sendSmsFromLead).mockResolvedValueOnce({
      ok: true,
      data: { outcome: { status: "queued", messageId: "unexpected-queue" } },
    } as Awaited<ReturnType<typeof sendSmsFromLead>>);
    render(
      <InboxDetail
        data={makeData({ contactId: "contact-invalid-immediate-send" })}
        assigneeEmails={{}}
        currentUserId="user-1"
      />,
    );

    const composer = screen.getByLabelText("Reply to this lead");
    await user.type(composer, "keep this draft");
    await user.click(screen.getByTestId("inline-reply-send"));

    await waitFor(() => expect(sendSmsFromLead).toHaveBeenCalledOnce());
    expect(composer).toHaveValue("keep this draft");
    expect(toast.error).toHaveBeenCalledWith("Send did not complete", {
      description:
        "The server queued this reply unexpectedly. Review Outbox before retrying.",
    });
  });

  it("explains a missing approved sender and preserves the reply draft", async () => {
    const user = userEvent.setup();
    vi.mocked(sendSmsFromLead).mockResolvedValueOnce({
      ok: true,
      data: {
        outcome: {
          status: "blocked_no_approved_sender",
          reason: "No approved sender is available for this conversation.",
        },
      },
    });
    render(
      <InboxDetail
        data={makeData({ contactId: "contact-no-approved-sender" })}
        assigneeEmails={{}}
        currentUserId="user-1"
      />,
    );

    const composer = screen.getByLabelText("Reply to this lead");
    await user.type(composer, "keep this draft too");
    await user.click(screen.getByTestId("inline-reply-send"));

    await waitFor(() => expect(sendSmsFromLead).toHaveBeenCalledOnce());
    expect(toast.error).toHaveBeenCalledWith("No approved sender", {
      description: "No approved sender is available for this conversation.",
    });
    expect(composer).toHaveValue("keep this draft too");
  });

  it("keeps a lost-response draft gated until the same-route send becomes terminal", async () => {
    const user = userEvent.setup();
    let rejectSend: ((reason: Error) => void) | undefined;
    vi.mocked(sendSmsFromLead).mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectSend = reject;
        }),
    );
    const data = makeData({
      contactId: "contact-outbound-pending",
      propertyId: "prop-outbound-pending",
      threadId: "conv-outbound-pending",
      conversationId: "conv-outbound-pending",
    });

    const view = render(
      <InboxDetail data={data} assigneeEmails={{}} currentUserId="user-1" />,
    );

    const composer = screen.getByLabelText("Reply to this lead");
    await user.type(composer, "preserve after provider failure");
    await user.click(screen.getByTestId("inline-reply-send"));
    await waitFor(() => expect(sendSmsFromLead).toHaveBeenCalledOnce());

    const insertSubscription = supabaseMock.subscriptions.find(
      (subscription) =>
        subscription.type === "postgres_changes" &&
        subscription.filter.event === "INSERT",
    );
    expect(insertSubscription).toBeDefined();

    await act(async () => {
      insertSubscription!.callback({
        new: makeMessage({
          id: "outbound-pending",
          body: "preserve after provider failure",
          direction: "outbound",
          status: "pending",
          contact_id: data.contactId,
          property_id: data.propertyId,
          conversation_id: data.conversationId,
        }),
      });
    });

    expect(screen.getByTestId("inline-reply-refreshing")).toHaveTextContent(
      "Updating the thread phone before reply",
    );
    expect(screen.getByLabelText("Reply to this lead")).toHaveValue(
      "preserve after provider failure",
    );
    expect(screen.getByTestId("inline-reply-send")).toBeDisabled();
    expect(refreshCalls).toHaveLength(0);

    await act(async () => {
      rejectSend?.(new Error("Network connection lost"));
    });

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("Send not confirmed", {
        description:
          "Sandra lost the send result. Check the thread before retrying to avoid a duplicate message.",
      });
    });
    expect(screen.getByLabelText("Reply to this lead")).toHaveValue(
      "preserve after provider failure",
    );
    expect(screen.getByTestId("inline-reply-send")).toBeDisabled();

    const updateSubscription = supabaseMock.subscriptions.find(
      (subscription) =>
        subscription.type === "postgres_changes" &&
        subscription.filter.event === "UPDATE",
    );
    const failedMessage = makeMessage({
      id: "outbound-pending",
      body: "preserve after provider failure",
      direction: "outbound",
      status: "failed",
      contact_id: data.contactId,
      property_id: data.propertyId,
      conversation_id: data.conversationId,
    });
    await act(async () => {
      updateSubscription!.callback({ new: failedMessage });
    });
    expect(refreshCalls.length).toBeGreaterThan(0);

    view.rerender(
      <InboxDetail
        data={{ ...data, initialMessages: [failedMessage] }}
        assigneeEmails={{}}
        currentUserId="user-1"
      />,
    );
    expect(screen.getByLabelText("Reply to this lead")).toHaveValue(
      "preserve after provider failure",
    );
    expect(screen.getByTestId("inline-reply-send")).toBeEnabled();
  });

  it("unlocks a live pending gate from an explicit terminal server snapshot", async () => {
    const user = userEvent.setup();
    let resolveSend:
      | ((value: Awaited<ReturnType<typeof sendSmsFromLead>>) => void)
      | undefined;
    vi.mocked(sendSmsFromLead).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveSend = resolve;
        }),
    );
    const data = makeData({
      contactId: "contact-missed-terminal-update",
      propertyId: "prop-missed-terminal-update",
      threadId: "conv-missed-terminal-update",
      conversationId: "conv-missed-terminal-update",
    });
    const view = render(
      <InboxDetail data={data} assigneeEmails={{}} currentUserId="user-1" />,
    );
    const draft = "preserve through missed terminal event";
    await user.type(screen.getByLabelText("Reply to this lead"), draft);
    await user.click(screen.getByTestId("inline-reply-send"));
    await waitFor(() => expect(sendSmsFromLead).toHaveBeenCalledOnce());

    const insertSubscription = supabaseMock.subscriptions.find(
      (subscription) =>
        subscription.type === "postgres_changes" &&
        subscription.filter.event === "INSERT",
    );
    const pendingMessage = makeMessage({
      id: "pending-with-missed-terminal-update",
      body: draft,
      direction: "outbound",
      status: "pending",
      contact_id: data.contactId,
      property_id: data.propertyId,
      conversation_id: data.conversationId,
    });
    await act(async () => {
      insertSubscription!.callback({ new: pendingMessage });
    });
    expect(screen.getByTestId("inline-reply-send")).toBeDisabled();

    await act(async () => {
      resolveSend?.({
        ok: true,
        data: {
          outcome: {
            status: "sent",
            messageId: pendingMessage.id,
            externalId: "provider-missed-terminal-update",
          },
        },
      } as Awaited<ReturnType<typeof sendSmsFromLead>>);
    });
    expect(refreshCalls.length).toBeGreaterThan(0);

    // Simulate that refresh returning the terminal database row while the
    // corresponding Realtime UPDATE was missed during a disconnect.
    view.rerender(
      <InboxDetail
        data={{
          ...data,
          initialMessages: [{ ...pendingMessage, status: "sent" }],
        }}
        assigneeEmails={{}}
        currentUserId="user-1"
      />,
    );

    expect(
      screen.queryByTestId("inline-reply-refreshing"),
    ).not.toBeInTheDocument();
    await user.type(
      screen.getByLabelText("Reply to this lead"),
      "new draft after terminal snapshot",
    );
    expect(screen.getByTestId("inline-reply-send")).toBeEnabled();
  });

  it.each([false, true])("starts gated when the initial snapshot contains a pending send (focused=%s)", async focused => {
    const revalidate = vi.fn();
    const user = userEvent.setup();
    const priorRoute = makeMessage({
      id: "initial-pending-prior-route",
      body: "prior route",
      direction: "inbound",
      status: "received",
      contact_id: "contact-initial-pending",
      property_id: "prop-initial-pending",
      conversation_id: "conv-initial-pending",
      from_address: "+15550000001",
      to_address: "+18162804181",
      created_at: "2026-04-29T12:00:00Z",
    });
    const pendingMessage = makeMessage({
      id: "pending-before-page-load",
      body: "already pending",
      direction: "outbound",
      status: "pending",
      contact_id: "contact-initial-pending",
      property_id: "prop-initial-pending",
      conversation_id: "conv-initial-pending",
      from_address: "+18162804181",
      to_address: "+15550000001",
      created_at: "2026-04-29T12:01:00Z",
    });
    const data = makeData({
      contactId: "contact-initial-pending",
      propertyId: "prop-initial-pending",
      threadId: "conv-initial-pending",
      conversationId: "conv-initial-pending",
      threadCustomerPhone: priorRoute.from_address,
      threadBusinessPhone: priorRoute.to_address,
      contactPhone: priorRoute.from_address,
      replyToPhone: priorRoute.from_address,
      initialMessages: [priorRoute, pendingMessage],
    });
    const view = render(
      <InboxDetail data={data} assigneeEmails={{}} currentUserId="user-1" onRevalidate={focused ? revalidate : undefined} />,
    );

    await user.type(
      screen.getByLabelText("Reply to this lead"),
      "draft while prior send is pending",
    );
    expect(screen.getByTestId("inline-reply-refreshing")).toBeInTheDocument();
    expect(screen.getByTestId("inline-reply-send")).toBeDisabled();

    await waitFor(() => {
      expect(supabaseMock.subscriptions.length).toBeGreaterThan(1);
    });
    const updateSubscription = supabaseMock.subscriptions.find(
      (subscription) =>
        subscription.type === "postgres_changes" &&
        subscription.filter.event === "UPDATE",
    );
    const sentMessage = { ...pendingMessage, status: "sent" };
    await act(async () => {
      updateSubscription!.callback({ new: sentMessage });
    });

    if (focused) { expect(revalidate).toHaveBeenCalledOnce(); expect(refreshCalls).toHaveLength(0); }
    else expect(refreshCalls.length).toBeGreaterThan(0);
    expect(screen.getByTestId("inline-reply-send")).toBeDisabled();
    view.rerender(
      <InboxDetail
        data={{ ...data, initialMessages: [priorRoute, sentMessage] }}
        onRevalidate={focused ? revalidate : undefined}
        assigneeEmails={{}}
        currentUserId="user-1"
      />,
    );

    expect(
      screen.queryByTestId("inline-reply-refreshing"),
    ).not.toBeInTheDocument();
    expect(screen.getByLabelText("Reply to this lead")).toHaveValue(
      "draft while prior send is pending",
    );
    expect(screen.getByTestId("inline-reply-send")).toBeEnabled();
  });

  it.each([
    {
      routeChange: "customer phone",
      fromAddress: "+18162804181",
      toAddress: "+15550000003",
    },
    {
      routeChange: "Sandra sender",
      fromAddress: "+18162804182",
      toAddress: "+15551234567",
    },
  ])(
    "keeps the draft gated until another outbound confirms the changed $routeChange",
    async ({ fromAddress, routeChange, toAddress }) => {
      const user = userEvent.setup();
      const data = makeData({
        contactId: `contact-route-${routeChange}`,
        propertyId: `prop-route-${routeChange}`,
        threadId: `conv-route-${routeChange}`,
        conversationId: `conv-route-${routeChange}`,
      });

      const view = render(
        <InboxDetail data={data} assigneeEmails={{}} currentUserId="user-1" />,
      );

      const draft = `preserve ${routeChange} draft`;
      await user.type(screen.getByLabelText("Reply to this lead"), draft);

      await waitFor(() => {
        expect(supabaseMock.subscriptions.length).toBeGreaterThan(0);
      });
      const insertSubscription = supabaseMock.subscriptions.find(
        (subscription) =>
          subscription.type === "postgres_changes" &&
          subscription.filter.event === "INSERT",
      );
      const updateSubscription = supabaseMock.subscriptions.find(
        (subscription) =>
          subscription.type === "postgres_changes" &&
          subscription.filter.event === "UPDATE",
      );
      expect(insertSubscription).toBeDefined();
      expect(updateSubscription).toBeDefined();

      await act(async () => {
        insertSubscription!.callback({
          new: makeMessage({
            id: `outbound-route-${routeChange}`,
            body: "sent somewhere else",
            direction: "outbound",
            status: "pending",
            contact_id: data.contactId,
            property_id: data.propertyId,
            conversation_id: data.conversationId,
            from_address: fromAddress,
            to_address: toAddress,
          }),
        });
      });

      expect(screen.getByTestId("inline-reply-refreshing")).toHaveTextContent(
        "Updating the thread phone before reply",
      );
      expect(screen.getByTestId("inline-reply")).toBeInTheDocument();
      expect(screen.getByLabelText("Reply to this lead")).toHaveValue(draft);
      expect(screen.getByTestId("inline-reply-send")).toBeDisabled();
      expect(refreshCalls).toHaveLength(0);

      await act(async () => {
        updateSubscription!.callback({
          new: makeMessage({
            id: `outbound-route-${routeChange}`,
            body: "sent somewhere else",
            direction: "outbound",
            status: "sent",
            contact_id: data.contactId,
            property_id: data.propertyId,
            conversation_id: data.conversationId,
            from_address: fromAddress,
            to_address: toAddress,
          }),
        });
      });
      expect(refreshCalls.length).toBeGreaterThan(0);

      view.rerender(
        <InboxDetail
          data={{
            ...data,
            threadCustomerPhone: toAddress,
            threadBusinessPhone: fromAddress,
            replyToPhone: toAddress,
            initialMessages: [
              makeMessage({
                id: `outbound-route-${routeChange}`,
                body: "sent somewhere else",
                direction: "outbound",
                status: "sent",
                contact_id: data.contactId,
                property_id: data.propertyId,
                conversation_id: data.conversationId,
                from_address: fromAddress,
                to_address: toAddress,
              }),
            ],
          }}
          assigneeEmails={{}}
          currentUserId="user-1"
        />,
      );

      expect(
        screen.queryByTestId("inline-reply-refreshing"),
      ).not.toBeInTheDocument();
      expect(screen.getByLabelText("Reply to this lead")).toHaveValue(draft);
      expect(screen.getByTestId("inline-reply-send")).toBeEnabled();

      await user.click(screen.getByTestId("inline-reply-send"));
      await waitFor(() => {
        expect(sendSmsFromLead).toHaveBeenCalledWith(
          data.propertyId,
          draft,
          fromAddress,
          false,
          toAddress,
          null,
        );
      });
    },
  );

  it("restores the prior route and draft when a changed-route attempt fails", async () => {
    const user = userEvent.setup();
    const data = makeData({
      contactId: "contact-route-failed",
      propertyId: "prop-route-failed",
      threadId: "conv-route-failed",
      conversationId: "conv-route-failed",
      threadCustomerPhone: "+15550000001",
      threadBusinessPhone: "+18162804181",
      contactPhone: "+15550000001",
      replyToPhone: "+15550000001",
      initialMessages: [
        makeMessage({
          id: "prior-authoritative-route",
          body: "prior route",
          direction: "inbound",
          status: "received",
          contact_id: "contact-route-failed",
          property_id: "prop-route-failed",
          conversation_id: "conv-route-failed",
          from_address: "+15550000001",
          to_address: "+18162804181",
        }),
      ],
    });
    const view = render(
      <InboxDetail data={data} assigneeEmails={{}} currentUserId="user-1" />,
    );
    const draft = "preserve failed alternate route draft";
    await user.type(screen.getByLabelText("Reply to this lead"), draft);

    await waitFor(() => {
      expect(supabaseMock.subscriptions.length).toBeGreaterThan(1);
    });
    const insertSubscription = supabaseMock.subscriptions.find(
      (subscription) =>
        subscription.type === "postgres_changes" &&
        subscription.filter.event === "INSERT",
    );
    const updateSubscription = supabaseMock.subscriptions.find(
      (subscription) =>
        subscription.type === "postgres_changes" &&
        subscription.filter.event === "UPDATE",
    );
    const failedAttempt = makeMessage({
      id: "failed-alternate-route",
      body: "failed alternate route",
      direction: "outbound",
      status: "pending",
      contact_id: data.contactId,
      property_id: data.propertyId,
      conversation_id: data.conversationId,
      from_address: "+18162804182",
      to_address: "+15550000002",
    });

    await act(async () => {
      insertSubscription!.callback({ new: failedAttempt });
    });
    expect(screen.getByTestId("inline-reply-send")).toBeDisabled();
    expect(screen.getByLabelText("Reply to this lead")).toHaveValue(draft);

    await act(async () => {
      updateSubscription!.callback({
        new: { ...failedAttempt, status: "failed" },
      });
    });
    expect(refreshCalls.length).toBeGreaterThan(0);

    view.rerender(
      <InboxDetail
        data={{
          ...data,
          initialMessages: [
            ...data.initialMessages,
            { ...failedAttempt, status: "failed" },
          ],
        }}
        assigneeEmails={{}}
        currentUserId="user-1"
      />,
    );

    expect(screen.getByTestId("inline-reply-send")).toBeEnabled();
    expect(screen.getByLabelText("Reply to this lead")).toHaveValue(draft);
    await user.click(screen.getByTestId("inline-reply-send"));
    await waitFor(() => {
      expect(sendSmsFromLead).toHaveBeenCalledWith(
        data.propertyId,
        draft,
        data.threadBusinessPhone,
        false,
        data.replyToPhone,
        "prior-authoritative-route",
      );
    });
  });

  it("falls back when a previously sent route later fails after page load", async () => {
    const user = userEvent.setup();
    const priorRoute = makeMessage({
      id: "prior-route-before-late-failure",
      body: "prior route",
      direction: "inbound",
      status: "received",
      contact_id: "contact-late-failure",
      property_id: "prop-late-failure",
      conversation_id: "conv-late-failure",
      from_address: "+15550000001",
      to_address: "+18162804181",
      created_at: "2026-04-29T12:00:00Z",
    });
    const sentRoute = makeMessage({
      id: "sent-route-that-later-fails",
      body: "sent alternate route",
      direction: "outbound",
      status: "sent",
      contact_id: "contact-late-failure",
      property_id: "prop-late-failure",
      conversation_id: "conv-late-failure",
      from_address: "+18162804182",
      to_address: "+15550000002",
      created_at: "2026-04-29T12:01:00Z",
    });
    const data = makeData({
      contactId: "contact-late-failure",
      propertyId: "prop-late-failure",
      threadId: "conv-late-failure",
      conversationId: "conv-late-failure",
      threadCustomerPhone: "+15550000002",
      threadBusinessPhone: "+18162804182",
      contactPhone: "+15550000002",
      replyToPhone: "+15550000002",
      initialMessages: [priorRoute, sentRoute],
    });
    const view = render(
      <InboxDetail data={data} assigneeEmails={{}} currentUserId="user-1" />,
    );
    const draft = "preserve draft through late failure";
    await user.type(screen.getByLabelText("Reply to this lead"), draft);

    await waitFor(() => {
      expect(supabaseMock.subscriptions.length).toBeGreaterThan(1);
    });
    const updateSubscription = supabaseMock.subscriptions.find(
      (subscription) =>
        subscription.type === "postgres_changes" &&
        subscription.filter.event === "UPDATE",
    );

    await act(async () => {
      updateSubscription!.callback({
        new: { ...sentRoute, status: "failed" },
      });
    });

    expect(screen.getByTestId("inline-reply-refreshing")).toBeInTheDocument();
    expect(screen.getByTestId("inline-reply-send")).toBeDisabled();
    expect(screen.getByLabelText("Reply to this lead")).toHaveValue(draft);
    expect(refreshCalls.length).toBeGreaterThan(0);

    view.rerender(
      <InboxDetail
        data={{
          ...data,
          threadCustomerPhone: priorRoute.from_address,
          threadBusinessPhone: priorRoute.to_address,
          contactPhone: priorRoute.from_address,
          replyToPhone: priorRoute.from_address,
          initialMessages: [
            priorRoute,
            { ...sentRoute, status: "failed" },
          ],
        }}
        assigneeEmails={{}}
        currentUserId="user-1"
      />,
    );

    expect(
      screen.queryByTestId("inline-reply-refreshing"),
    ).not.toBeInTheDocument();
    expect(screen.getByLabelText("Reply to this lead")).toHaveValue(draft);
    expect(screen.getByTestId("inline-reply-send")).toBeEnabled();

    await user.click(screen.getByTestId("inline-reply-send"));
    await waitFor(() => {
      expect(sendSmsFromLead).toHaveBeenCalledWith(
        data.propertyId,
        draft,
        priorRoute.to_address,
        false,
        priorRoute.from_address,
        "prior-route-before-late-failure",
      );
    });
  });

  it("blocks the reply composer when the exact saved thread phone is a landline", () => {
    render(
      <InboxDetail
        data={makeData({
          contactId: "contact-thread-landline",
          propertyId: "prop-thread-landline",
          threadCustomerPhone: "+15550000002",
          contactPhone: "+15550000002",
          replyToPhone: null,
          replyToPhoneLineType: "landline",
        })}
        assigneeEmails={{}}
        currentUserId="user-1"
      />,
    );

    expect(screen.getByTestId("inline-reply-restricted")).toHaveTextContent(
      "saved as a landline",
    );
    expect(screen.queryByLabelText("Reply to this lead")).not.toBeInTheDocument();
  });

  it("explains that a queued-only conversation has no confirmed reply route", () => {
    render(
      <InboxDetail
        data={makeData({
          contactId: "contact-queued-only",
          propertyId: "prop-queued-only",
          threadCustomerPhone: null,
          threadBusinessPhone: null,
          contactPhone: null,
          replyToPhone: null,
          replyToPhoneLineType: null,
          initialMessages: [
            makeMessage({
              id: "queued-only-route",
              contact_id: "contact-queued-only",
              property_id: "prop-queued-only",
              direction: "outbound",
              status: "queued",
              body: "queued only",
            }),
          ],
        })}
        assigneeEmails={{}}
        currentUserId="user-1"
      />,
    );

    expect(screen.getByTestId("inline-reply-restricted")).toHaveTextContent(
      "does not have a confirmed SMS reply route yet",
    );
    expect(screen.getByTestId("inline-reply-restricted")).toHaveTextContent(
      "Open the lead to send from a saved mobile number",
    );
    expect(screen.queryByText(/not saved on the homeowner contact/i)).not.toBeInTheDocument();
  });

  it("renders a persisted queued reply after reload instead of dropping it from the thread", () => {
    render(
      <InboxDetail
        data={makeData({
          contactId: "contact-persisted-queued",
          propertyId: "prop-persisted-queued",
          initialMessages: [
            makeMessage({
              id: "queued-after-reload",
              contact_id: "contact-persisted-queued",
              property_id: "prop-persisted-queued",
              conversation_id: "conv-contact-persisted-queued",
              direction: "outbound",
              status: "queued",
              body: "durable queued body",
            }),
          ],
        })}
        assigneeEmails={{}}
        currentUserId="user-1"
      />,
    );

    expect(screen.getByText("durable queued body")).toBeInTheDocument();
    expect(
      screen.getByTestId("messages-thread-delivery-status"),
    ).toHaveTextContent("Queued · in Outbox");
  });

  it("pauses Messages replies after a live same-thread insert until server detail refreshes", async () => {
    const user = userEvent.setup();
    const data = makeData({
      contactId: "contact-live-refresh",
      propertyId: "prop-live-refresh",
      threadId: "conv-live-refresh",
      conversationId: "conv-live-refresh",
      threadCustomerPhone: "+15550000001",
      contactPhone: "+15550000001",
      replyToPhone: "+15550000001",
      initialMessages: [
        makeMessage({
          id: "initial-live-refresh",
          body: "old phone",
          direction: "inbound",
          contact_id: "contact-live-refresh",
          property_id: "prop-live-refresh",
          conversation_id: "conv-live-refresh",
          from_address: "+15550000001",
        }),
      ],
    });

    const view = render(
      <InboxDetail data={data} assigneeEmails={{}} currentUserId="user-1" />,
    );

    await user.type(
      screen.getByLabelText("Reply to this lead"),
      "preserve inbound draft",
    );

    await waitFor(() => {
      expect(supabaseMock.subscriptions.length).toBeGreaterThan(0);
    });
    const insertSubscription = supabaseMock.subscriptions.find(
      (subscription) =>
        subscription.type === "postgres_changes" &&
        subscription.filter.event === "INSERT",
    );
    expect(insertSubscription).toBeDefined();

    await act(async () => {
      insertSubscription!.callback({
        new: makeMessage({
          id: "new-live-refresh",
          body: "new phone",
          direction: "inbound",
          contact_id: "contact-live-refresh",
          property_id: "prop-live-refresh",
          conversation_id: "conv-live-refresh",
          from_address: "+15550000002",
          created_at: "2026-04-29T12:01:00Z",
        }),
      });
    });

    expect(screen.getByTestId("inline-reply-refreshing")).toHaveTextContent(
      "Updating the thread phone before reply",
    );
    expect(screen.getByTestId("inline-reply")).toBeInTheDocument();
    expect(screen.getByLabelText("Reply to this lead")).toHaveValue(
      "preserve inbound draft",
    );
    expect(screen.getByTestId("inline-reply-send")).toBeDisabled();
    expect(refreshCalls.length).toBeGreaterThan(0);

    await user.keyboard("{Control>}{Enter}{/Control}");
    expect(sendSmsFromLead).not.toHaveBeenCalled();

    const refreshedMessages = [
      ...data.initialMessages,
      makeMessage({
        id: "new-live-refresh",
        body: "new phone",
        direction: "inbound",
        contact_id: "contact-live-refresh",
        property_id: "prop-live-refresh",
        conversation_id: "conv-live-refresh",
        from_address: "+15550000002",
        created_at: "2026-04-29T12:01:00Z",
      }),
    ];

    // The authoritative refresh can briefly report that the new thread phone
    // is not saved. The composer is hidden for safety, but remains mounted so
    // resolving the phone restores the operator's exact draft.
    view.rerender(
      <InboxDetail
        data={{
          ...data,
          threadCustomerPhone: "+15550000002",
          replyToPhone: null,
          initialMessages: refreshedMessages,
        }}
        assigneeEmails={{}}
        currentUserId="user-1"
      />,
    );

    expect(screen.getByTestId("inline-reply-restricted")).toHaveTextContent(
      "not saved on the homeowner contact",
    );
    expect(screen.queryByLabelText("Reply to this lead")).not.toBeInTheDocument();

    view.rerender(
      <InboxDetail
        data={{
          ...data,
          threadCustomerPhone: "+15550000002",
          replyToPhone: "+15550000002",
          initialMessages: refreshedMessages,
        }}
        assigneeEmails={{}}
        currentUserId="user-1"
      />,
    );

    expect(
      screen.queryByTestId("inline-reply-refreshing"),
    ).not.toBeInTheDocument();
    expect(screen.getByLabelText("Reply to this lead")).toHaveValue(
      "preserve inbound draft",
    );
    expect(screen.getByTestId("inline-reply-send")).toBeEnabled();

    await user.click(screen.getByTestId("inline-reply-send"));
    await waitFor(() => {
      expect(sendSmsFromLead).toHaveBeenCalledWith(
        data.propertyId,
        "preserve inbound draft",
        data.threadBusinessPhone,
        false,
        "+15550000002",
        "initial-live-refresh",
      );
    });
  });

  it("refreshes SMS restrictions for an inbound message on the existing route", async () => {
    const data = makeData({
      contactId: "contact-same-route-refresh",
      propertyId: "prop-same-route-refresh",
      threadId: "conv-same-route-refresh",
      conversationId: "conv-same-route-refresh",
      threadCustomerPhone: "+15550000001",
      threadBusinessPhone: "+18162804181",
      contactPhone: "+15550000001",
      replyToPhone: "+15550000001",
    });

    render(
      <InboxDetail data={data} assigneeEmails={{}} currentUserId="user-1" />,
    );
    await waitFor(() => {
      expect(supabaseMock.subscriptions.length).toBeGreaterThan(0);
    });
    const insertSubscription = supabaseMock.subscriptions.find(
      (subscription) =>
        subscription.type === "postgres_changes" &&
        subscription.filter.event === "INSERT",
    );

    await act(async () => {
      insertSubscription!.callback({
        new: makeMessage({
          id: "same-route-inbound",
          body: "STOP",
          direction: "inbound",
          contact_id: data.contactId,
          property_id: data.propertyId,
          conversation_id: data.conversationId,
          from_address: data.threadCustomerPhone,
          to_address: data.threadBusinessPhone,
          created_at: "2026-04-29T12:01:00Z",
        }),
      });
    });

    expect(screen.getByTestId("inline-reply-refreshing")).toHaveTextContent(
      "Updating the thread phone before reply",
    );
    expect(screen.getByTestId("inline-reply-send")).toBeDisabled();
    expect(refreshCalls.length).toBeGreaterThan(0);
  });

  it("does not render the homeowner reply composer for agent-only threads", () => {
    const data = makeData({
      contactId: "agent-contact",
      homeownerContactId: "homeowner-contact",
      agentContactId: "agent-contact",
      initialMessages: [],
    });

    render(
      <InboxDetail data={data} assigneeEmails={{}} currentUserId="user-1" />,
    );

    expect(screen.queryByTestId("inline-reply")).not.toBeInTheDocument();
    expect(screen.getByTestId("inline-reply-unavailable")).toHaveTextContent(
      "thread contact is the homeowner",
    );
    expectSharedOutcomeControls({ moveToLeadDisabled: false });
  });

  it("renders message outcomes without the old Nurture scheduling popover", () => {
    const data = makeData({
      contactId: "contact-outcomes",
      initialMessages: [],
    });

    render(
      <InboxDetail data={data} assigneeEmails={{}} currentUserId="user-1" />,
    );

    expectSharedOutcomeControls({ moveToLeadDisabled: false });
    expect(screen.queryByTestId("dispo-nurture")).not.toBeInTheDocument();
    expect(screen.queryByText("Follow up on")).not.toBeInTheDocument();
    expect(screen.queryByTestId("assignee-select")).not.toBeInTheDocument();
  });

  it("sets the needs_sequence live label from the picker", async () => {
    const user = userEvent.setup();
    const data = makeData({
      contactId: "contact-needs-sequence",
      initialMessages: [],
    });

    render(
      <InboxDetail data={data} assigneeEmails={{}} currentUserId="user-1" />,
    );

    await user.click(screen.getByTestId("dispo-needs-sequence").querySelector("button")!);
    await user.click(await screen.findByRole("button", { name: /Seller follow-up/ }));

    expect(setInboxDispoAndStartDripMock).toHaveBeenCalledWith("prop-1", "needs_sequence", "s1");
    await waitFor(() => {
      expect(screen.getAllByText("Needs drip")).toHaveLength(2);
    });
  });

  it("shows the active and replied header variants and labels only attributed drip texts", () => {
    const sent = makeMessage({ id: "drip-sent", body: "First follow-up", direction: "outbound", contact_id: "drip-ui" });
    const manual = makeMessage({ id: "manual-sent", body: "Manual reply", direction: "outbound", contact_id: "drip-ui", created_at: "2026-04-29T12:01:00Z" });
    const reply = makeMessage({ id: "seller-reply", body: "Yes please", direction: "inbound", contact_id: "drip-ui", created_at: "2026-04-29T12:02:00Z" });
    const drip = { enrollmentId: "e1", sequenceId: "s1", name: "Seller follow-up", step: 2, total: 4, replied: false, stoppedAt: null };
    const { rerender } = render(<InboxDetail data={makeData({ contactId: "drip-ui", drip, initialMessages: [sent, manual, reply], dripMessageLabels: { "drip-sent": "Drip · Seller follow-up · text 1 of 4" } })} assigneeEmails={{}} currentUserId="user-1" />);
    expect(screen.getByTestId("inbox-detail-drip-line")).toHaveTextContent("In Seller follow-up · text 2 of 4");
    expect(screen.getByTestId("messages-thread-drip-label")).toHaveTextContent("text 1 of 4");
    expect(screen.getAllByTestId("messages-thread-drip-label")).toHaveLength(1);
    rerender(<InboxDetail data={makeData({ contactId: "drip-ui", drip: { ...drip, replied: true, stoppedAt: "2026-04-29T12:02:00Z" }, initialMessages: [sent, manual, reply], dripMessageLabels: { "drip-sent": "Drip · Seller follow-up · text 1 of 4" }, dripReplyMessageIds: ["seller-reply"], dripReplyLabels: { "seller-reply": "Reply to drip text 1" } })} assigneeEmails={{}} currentUserId="user-1" />);
    expect(screen.getByTestId("inbox-detail-drip-line")).toHaveTextContent("Was in Seller follow-up · stopped Apr 29 when they replied");
    expect(screen.getByTestId("messages-thread-drip-reply")).toHaveTextContent("Reply to drip text 1");
    rerender(<InboxDetail data={makeData({ contactId: "drip-ui", drip: { ...drip, status: "active", replied: false, stoppedAt: "2026-04-29T12:02:00Z" }, initialMessages: [sent, manual, reply], dripReplyMessageIds: ["seller-reply"], dripReplyLabels: { "seller-reply": "Reply to drip text 1" } })} assigneeEmails={{}} currentUserId="user-1" />);
    expect(screen.getByTestId("inbox-detail-drip-line")).toHaveTextContent("In Seller follow-up · text 2 of 4");
    expect(screen.getByTestId("messages-thread-drip-reply")).toHaveTextContent("Reply to drip text 1");
    rerender(<InboxDetail data={makeData({ contactId: "drip-ui", drip: { ...drip, status: "completed", replied: false, stoppedAt: "2026-04-29T12:02:00Z" }, initialMessages: [sent, manual, reply], dripReplyMessageIds: ["seller-reply"], dripReplyLabels: { "seller-reply": "Reply to drip text 1" } })} assigneeEmails={{}} currentUserId="user-1" />);
    expect(screen.getByTestId("inbox-detail-drip-line")).toHaveTextContent("Was in Seller follow-up · finished, then they replied");
    expect(screen.getByTestId("messages-thread-drip-reply")).toHaveTextContent("Reply to drip text 1");
    rerender(<InboxDetail data={makeData({ contactId: "drip-ui", drip: { ...drip, status: "completed", replied: false, stoppedAt: null }, initialMessages: [sent, manual], dripMessageLabels: { "drip-sent": "Drip · Seller follow-up · text 1 of 4" } })} assigneeEmails={{}} currentUserId="user-1" />);
    expect(screen.getByTestId("inbox-detail-drip-line")).toHaveTextContent("Was in Seller follow-up · ended");
    expect(screen.getByTestId("inbox-detail-drip-line")).not.toHaveTextContent("text 2 of 4");
  });

  it.each([
    { label: "failed", statuses: ["failed"], visible: true },
    { label: "uncertain legacy failure", statuses: ["failed"], metadata: { providerOutcome: "provider_unknown" }, visible: true },
    { label: "sent", statuses: ["sent"], visible: false },
    { label: "delivered", statuses: ["delivered"], visible: false },
    { label: "pending", statuses: ["pending"], visible: false },
    { label: "queued", statuses: ["queued"], visible: false },
    { label: "failed then sent", statuses: ["failed", "sent"], visible: false },
  ])("renders the Replied to drip pill after $label rep messages", ({ statuses, metadata, visible }) => {
    const replied = !statuses.some(outboundStatusClearsDripReply);
    render(<InboxDetail data={makeData({
      contactId: "drip-status-ui",
      drip: { enrollmentId: "e1", sequenceId: "s1", name: "Seller follow-up", step: 2, total: 4, status: "paused", replied, stoppedAt: "2026-04-29T12:02:00Z" },
      initialMessages: statuses.map((status, index) => makeMessage({ id: `rep-status-${index}`, body: "Rep reply", contact_id: "drip-status-ui", direction: "outbound", status: status as MessageRow["status"], metadata: index === 0 ? metadata : undefined })),
    })} assigneeEmails={{}} currentUserId="user-1" />);
    expect(Boolean(screen.queryByText("Replied to drip"))).toBe(visible);
  });

  it("preserves the saved outcome and offers switch when enrollment reports an active drip", async () => {
    setInboxDispoAndStartDripMock.mockResolvedValueOnce({ ok: true, enrollment: { status: "skipped", reason: "Already in Current drip, text 1 of 2. Stop it or switch." } });
    changeDripActionMock.mockResolvedValueOnce({ ok: true, data: { status: "enrolled", reason: "Enrolled" } });
    const user = userEvent.setup();
    render(<InboxDetail data={makeData({ contactId: "duplicate-drip", drip: { enrollmentId: "e1", sequenceId: "current", name: "Current drip", step: 1, total: 2, status: "active", replied: false, stoppedAt: null } })} assigneeEmails={{}} currentUserId="user-1" />);
    await user.click(screen.getByTestId("dispo-needs-sequence").querySelector("button")!);
    await user.click(await screen.findByRole("button", { name: /Seller follow-up/ }));
    expect(await screen.findByTestId("drip-cant-start")).toHaveTextContent("The outcome was saved. Already in Current drip, text 1 of 2. Stop it or switch.");
    expect(setOutreachDispoMock).not.toHaveBeenCalled();
    expect(setInboxDispoAndStartDripMock).toHaveBeenCalledWith("prop-1", "needs_sequence", "s1");
    expect(screen.getByRole("link", { name: "Open lead" })).toHaveAttribute("href", "/leads/prop-1");
    await user.click(screen.getByRole("button", { name: "Switch to this drip" }));
    expect(changeDripActionMock).toHaveBeenCalledWith("e1", "s1");
  });

  it("starts another drip after the previous enrollment completed", async () => {
    setInboxDispoAndStartDripMock.mockClear();
    const user = userEvent.setup();
    render(<InboxDetail data={makeData({ contactId: "finished-drip", drip: { enrollmentId: "finished", sequenceId: "old", name: "Old drip", step: 2, total: 2, status: "completed", replied: false, stoppedAt: null } })} assigneeEmails={{}} currentUserId="user-1" />);
    await user.click(screen.getByTestId("dispo-needs-sequence").querySelector("button")!);
    await user.click(await screen.findByRole("button", { name: /Seller follow-up/ }));
    await waitFor(() => expect(setInboxDispoAndStartDripMock).toHaveBeenCalledWith("prop-1", "needs_sequence", "s1"));
    expect(screen.queryByTestId("drip-cant-start")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Switch to this drip" })).not.toBeInTheDocument();
    expect(changeDripActionMock).not.toHaveBeenCalled();
  });

  it("offers switch for a drip paused after a reply and never labels it as sending", async () => {
    setInboxDispoAndStartDripMock.mockResolvedValueOnce({ ok: true, enrollment: { status: "skipped", reason: "Already in Current drip, text 2 of 4. Stop it or switch." } });
    const user = userEvent.setup();
    render(<InboxDetail data={makeData({ contactId: "paused-drip", drip: { enrollmentId: "e1", sequenceId: "current", name: "Current drip", step: 2, total: 4, status: "paused", replied: true, stoppedAt: "2026-04-30T02:00:00Z", timeZone: "America/Chicago" } })} assigneeEmails={{}} currentUserId="user-1" />);
    expect(screen.getByTestId("inbox-detail-drip-line")).toHaveTextContent("stopped Apr 29 when they replied");
    await user.click(screen.getByTestId("dispo-needs-sequence").querySelector("button")!);
    await user.click(await screen.findByRole("button", { name: /Seller follow-up/ }));
    expect(await screen.findByTestId("drip-cant-start")).toHaveTextContent("Already in Current drip, text 2 of 4.");
    expect(screen.getByRole("button", { name: "Switch to this drip" })).toBeInTheDocument();
    expect(setInboxDispoAndStartDripMock).toHaveBeenCalledWith("prop-1", "needs_sequence", "s1");
  });

  it("describes a manually paused drip without implying another text is scheduled", () => {
    render(<InboxDetail data={makeData({ contactId: "manual-pause", drip: { enrollmentId: "e1", sequenceId: "current", name: "Current drip", step: 2, total: 4, status: "paused", replied: false, stoppedAt: null } })} assigneeEmails={{}} currentUserId="user-1" />);
    expect(screen.getByTestId("inbox-detail-drip-line")).toHaveTextContent("Paused in Current drip · text 2 of 4");
  });

  it("uses the server duplicate result without offering a same-drip switch", async () => {
    setInboxDispoAndStartDripMock.mockResolvedValueOnce({ ok: true, enrollment: { status: "skipped", reason: "Already in this drip" } });
    const user = userEvent.setup();
    render(<InboxDetail data={makeData({ contactId: "same-drip", drip: { enrollmentId: "e1", sequenceId: "s1", name: "Seller follow-up", step: 1, total: 2, status: "active", replied: false, stoppedAt: null } })} assigneeEmails={{}} currentUserId="user-1" />);
    await user.click(screen.getByTestId("dispo-needs-sequence").querySelector("button")!);
    await user.click(await screen.findByRole("button", { name: /Seller follow-up/ }));
    expect(await screen.findByTestId("drip-cant-start")).toHaveTextContent("Already in this drip");
    expect(screen.queryByRole("button", { name: "Switch to this drip" })).not.toBeInTheDocument();
    expect(setInboxDispoAndStartDripMock).toHaveBeenCalledWith("prop-1", "needs_sequence", "s1");
    expect(changeDripActionMock).not.toHaveBeenCalled();
  });

  it("shows the exact enrollment reason after the outcome saves", async () => {
    setInboxDispoAndStartDripMock.mockResolvedValueOnce({ ok: true, enrollment: { status: "skipped", reason: "Lead has no phone number." } });
    const user = userEvent.setup();
    render(<InboxDetail data={makeData({ contactId: "missing-phone" })} assigneeEmails={{}} currentUserId="user-1" />);
    await user.click(screen.getByTestId("dispo-needs-sequence").querySelector("button")!);
    await user.click(await screen.findByRole("button", { name: /Seller follow-up/ }));
    expect(await screen.findByTestId("drip-cant-start")).toHaveTextContent("The outcome was saved. Lead has no phone number.");
    expect(screen.queryByRole("button", { name: "Switch to this drip" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open lead" })).toHaveAttribute("href", "/leads/prop-1");
  });

  it("leaves needs_sequence to the follow-up owner without enrollment", async () => {
    const user = userEvent.setup();
    render(<InboxDetail data={makeData({ contactId: "contact-leave" })} assigneeEmails={{}} currentUserId="user-1" />);
    await user.click(screen.getByTestId("dispo-needs-sequence").querySelector("button")!);
    await user.click(await screen.findByRole("button", { name: "Leave it to the follow-up owner" }));
    expect(setOutreachDispoMock).toHaveBeenCalledWith("prop-1", "needs_sequence");
    expect(setInboxDispoAndStartDripMock).not.toHaveBeenCalled();
  });

  it("sets nurture (Follow up) from the picker button", async () => {
    const user = userEvent.setup();
    const data = makeData({
      contactId: "contact-follow-up-click",
      initialMessages: [],
    });

    render(
      <InboxDetail data={data} assigneeEmails={{}} currentUserId="user-1" />,
    );

    await user.click(screen.getByTestId("dispo-follow-up"));

    expect(setOutreachDispoMock).toHaveBeenCalledWith("prop-1", "nurture");
  });

  it("renders legacy nurture values as Follow up without changing the value", () => {
    const data = makeData({
      contactId: "contact-follow-up",
      outreachDispo: "nurture",
      initialMessages: [],
    });

    render(
      <InboxDetail data={data} assigneeEmails={{}} currentUserId="user-1" />,
    );

    // "Follow up" now appears twice when nurture is the active dispo: the
    // picker button and the active-disposition label.
    expect(screen.getAllByText("Follow up")).toHaveLength(2);
    expect(screen.queryByText("Legacy follow-up")).not.toBeInTheDocument();
    expect(screen.queryByText("Nurture")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Also start a drip" })).not.toBeInTheDocument();
  });

  it("offers a drip after not interested and enrolls without changing the outcome", async () => {
    const user = userEvent.setup();
    render(<InboxDetail data={makeData({ contactId: "contact-not-now", outreachDispo: "not_interested" })} assigneeEmails={{}} currentUserId="user-1" />);
    await user.click(screen.getByRole("button", { name: "Also start a drip" }));
    await user.click(await screen.findByRole("button", { name: /Seller follow-up/ }));
    expect(startDripForLeadsMock).toHaveBeenCalledWith("s1", ["prop-1"]);
    expect(setOutreachDispoMock).not.toHaveBeenCalled();
  });

  it("does not claim the outcome was saved when an additional drip is refused", async () => {
    startDripForLeadsMock.mockResolvedValue({
      ok: true,
      data: { results: [{ propertyId: "prop-1", status: "skipped", reason: "A rep is handling this lead personally (Nurture)." }] },
    });
    const user = userEvent.setup();
    render(<InboxDetail data={makeData({ contactId: "contact-not-now-refused", outreachDispo: "not_interested" })} assigneeEmails={{}} currentUserId="user-1" />);

    await user.click(screen.getByRole("button", { name: "Also start a drip" }));
    await user.click(await screen.findByRole("button", { name: /Seller follow-up/ }));

    expect(await screen.findByRole("status")).toHaveTextContent("Not enrolled: A rep is handling this lead personally (Nurture).");
    expect(screen.queryByText(/Saved\. Not enrolled/)).not.toBeInTheDocument();
    expect(setOutreachDispoMock).not.toHaveBeenCalled();
    expect(setInboxDispoAndStartDripMock).not.toHaveBeenCalled();
  });

  it("keeps lead promotion out of the More outcome menu", async () => {
    const user = userEvent.setup();
    const data = makeData({
      contactId: "contact-more-menu",
      initialMessages: [],
    });

    render(
      <InboxDetail data={data} assigneeEmails={{}} currentUserId="user-1" />,
    );

    await user.click(screen.getByTestId("dispo-more"));

    expect(await screen.findByTestId("dispo-bad-number")).toBeInTheDocument();
    expect(screen.getByTestId("dispo-opted-out")).toBeInTheDocument();
    expect(
      screen.queryByTestId("dispo-open-lead-task"),
    ).not.toBeInTheDocument();
  });

  it("message outcomes call setOutreachDispo without task scheduling fields", async () => {
    const user = userEvent.setup();
    const data = makeData({
      contactId: "contact-dispo-click",
      initialMessages: [],
    });

    render(
      <InboxDetail data={data} assigneeEmails={{}} currentUserId="user-1" />,
    );

    await user.click(screen.getByTestId("dispo-not-interested"));

    expect(setOutreachDispoMock).toHaveBeenCalledWith(
      "prop-1",
      "not_interested",
    );
  });

  it("marks permanent DNC only after an explicit confirm", async () => {
    const user = userEvent.setup();
    const data = makeData({
      contactId: "contact-permanent-dnc",
      propertyId: "prop-permanent-dnc",
      propertyStatus: "new_lead",
      isDncLocked: false,
      contactDoNotContact: false,
      contactSmsOptedOut: false,
      outreachDispo: null,
    });

    render(
      <InboxDetail data={data} assigneeEmails={{}} currentUserId="user-1" />,
    );

    expect(screen.getByTestId("assign-dropdown-trigger")).toBeInTheDocument();
    expect(screen.getByTestId("inline-reply")).toBeInTheDocument();
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);
    await user.click(screen.getByTestId("dispo-dnc"));
    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(setOutreachDispoMock).toHaveBeenCalledWith(
      "prop-permanent-dnc",
      "dnc",
    );
    confirmSpy.mockRestore();
    expect(screen.getByTestId("assign-dropdown-trigger")).toBeInTheDocument();
    expect(screen.getByTestId("inline-reply")).toBeInTheDocument();
  });

  it("keeps Do not call retryable after a committed failure on Messages", async () => {
    const user = userEvent.setup();
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);
    setOutreachDispoMock.mockResolvedValueOnce({ ok: false, error: "consent write failed", committed: true });
    const data = makeData({ contactId: "contact-prop-dnc-retry", propertyId: "prop-dnc-retry", isDncLocked: false, outreachDispo: null });
    render(<InboxDetail data={data} assigneeEmails={{}} currentUserId="user-1" />);
    await user.click(screen.getByTestId("dispo-dnc"));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("consent write failed"));
    expect(screen.getByTestId("dispo-dnc")).toBeEnabled();
    setOutreachDispoMock.mockResolvedValueOnce({ ok: true });
    await user.click(screen.getByTestId("dispo-dnc"));
    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(setOutreachDispoMock).toHaveBeenLastCalledWith("prop-dnc-retry", "dnc");
    await waitFor(() => expect(screen.getByTestId("dispo-dnc")).toBeDisabled());
    confirmSpy.mockRestore();
  });

  it("shows a plain error and saves nothing locally when Do not call fails outright", async () => {
    const user = userEvent.setup();
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);
    setOutreachDispoMock.mockResolvedValueOnce({ ok: false, error: "Not signed in" });
    const data = makeData({ contactId: "contact-prop-dnc-fail", propertyId: "prop-dnc-fail", isDncLocked: false, outreachDispo: null });
    render(<InboxDetail data={data} assigneeEmails={{}} currentUserId="user-1" />);
    await user.click(screen.getByTestId("dispo-dnc"));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Not signed in"));
    expect(screen.getByTestId("dispo-dnc")).toBeEnabled();
    expect(screen.getByTestId("dispo-dnc")).toHaveAttribute("aria-pressed", "false");
    confirmSpy.mockRestore();
  });

  it("offers Finish Do not call on a locked thread whose suppression did not finish", async () => {
    const user = userEvent.setup();
    setOutreachDispoMock.mockResolvedValueOnce({ ok: true });
    const data = makeData({
      contactId: "contact-prop-dnc-half",
      propertyId: "prop-dnc-half",
      isDncLocked: true,
      outreachDispo: "dnc",
      contactDoNotContact: false,
      contactSmsOptedOut: false,
    });
    render(<InboxDetail data={data} assigneeEmails={{}} currentUserId="user-1" />);
    expect(screen.getByTestId("messages-permanent-dnc-lock")).toBeInTheDocument();
    expect(screen.queryByTestId("dispo-dnc")).toBeNull();
    await user.click(screen.getByTestId("dnc-retry"));
    expect(setOutreachDispoMock).toHaveBeenCalledWith("prop-dnc-half", "dnc");
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Do not call finished"));
  });

  it("does not offer Finish Do not call once suppression is complete", () => {
    const data = makeData({
      contactId: "contact-prop-dnc-done",
      propertyId: "prop-dnc-done",
      isDncLocked: true,
      outreachDispo: "dnc",
      contactSmsOptedOut: true,
      smsConsentState: "opted_out",
      drip: null,
    });
    render(<InboxDetail data={data} assigneeEmails={{}} currentUserId="user-1" />);
    expect(screen.getByTestId("messages-permanent-dnc-lock")).toBeInTheDocument();
    expect(screen.queryByTestId("dnc-retry")).toBeNull();
  });

  it("confirms a pending Sandra disposition and leaves the Sandra Dispo queue", async () => {
    navigationSearch = "filter=dispo&thread=conv-contact-ai-review";
    const onBackToList = vi.fn();
    const user = userEvent.setup();
    const data = makeData({
      contactId: "contact-ai-review",
      outreachDispo: "not_interested",
      aiDispositionReview: {
        id: "review-1",
        status: "pending",
        disposition: "not_interested",
        reason: "Homeowner said they are not selling",
        sourceInboundMessageId: "message-1",
        sourceMessageBody: "Please stop asking. I am not selling.",
        createdAt: "2026-08-27T14:00:00.000Z",
      },
    });

    render(
      <InboxDetail
        data={data}
        assigneeEmails={{}}
        currentUserId="user-1"
        onBackToList={onBackToList}
      />,
    );

    expect(screen.getByTestId("sandra-dispo-review-banner")).toHaveTextContent(
      "Sandra marked this: Not interested",
    );
    expect(screen.getByTestId("sandra-dispo-review-banner")).toHaveTextContent(
      "Homeowner said they are not selling",
    );
    expect(screen.getByTestId("sandra-dispo-source-message")).toHaveTextContent(
      "Please stop asking. I am not selling.",
    );
    await user.click(screen.getByTestId("confirm-sandra-dispo"));

    expect(confirmAiDispositionReviewMock).toHaveBeenCalledWith("review-1");
    await waitFor(() => expect(onBackToList).toHaveBeenCalledOnce());
  });

  it("shows the suppression warning (toast + inline) and does not leave the queue when suppression is incomplete", async () => {
    navigationSearch = "filter=dispo&thread=conv-contact-ai-review";
    const warning = "Confirmed, but suppression incomplete — retry.";
    confirmAiDispositionReviewMock.mockResolvedValue({ ok: true, status: "confirmed", warning });
    vi.mocked(toast.success).mockClear();
    vi.mocked(toast.error).mockClear();
    const onBackToList = vi.fn();
    const user = userEvent.setup();
    const data = makeData({
      contactId: "contact-ai-review",
      outreachDispo: "opted_out",
      aiDispositionReview: {
        id: "review-2",
        status: "pending",
        disposition: "opted_out",
        reason: "Said stop",
        sourceInboundMessageId: "message-2",
        createdAt: "2026-08-27T14:00:00.000Z",
      },
    });

    render(<InboxDetail data={data} assigneeEmails={{}} currentUserId="user-1" onBackToList={onBackToList} />);
    await user.click(screen.getByTestId("confirm-sandra-dispo"));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(warning));
    expect(toast.success).not.toHaveBeenCalled();
    expect(screen.getByTestId("sandra-dispo-warning")).toHaveTextContent(warning);
    expect(onBackToList).not.toHaveBeenCalled();
  });

  it("keeps the Sandra review control visible on permanently locked DNC history", () => {
    const data = makeData({
      contactId: "contact-locked-review",
      propertyId: "prop-locked-review",
      outreachDispo: "dnc",
      isDncLocked: true,
      contactDoNotContact: true,
      contactSmsOptedOut: true,
      aiDispositionReview: {
        id: "review-dnc",
        status: "pending",
        disposition: "dnc",
        reason: "Threatening response",
        sourceInboundMessageId: "message-dnc",
        createdAt: "2026-08-27T14:00:00.000Z",
      },
    });

    render(
      <InboxDetail data={data} assigneeEmails={{}} currentUserId="user-1" />,
    );

    expect(screen.getByTestId("messages-permanent-dnc-lock")).toBeInTheDocument();
    expect(screen.getByTestId("confirm-sandra-dispo")).toBeInTheDocument();
    expect(screen.getByTestId("sandra-dispo-review-banner")).toHaveTextContent(
      "does not remove contact restrictions",
    );
    expect(screen.queryByTestId("dispo-wrong-number")).not.toBeInTheDocument();
  });

  it("treats a different manual outcome as correction but not a same-state click", async () => {
    navigationSearch = "filter=dispo&thread=conv-contact-review-correction";
    const onBackToList = vi.fn();
    const user = userEvent.setup();
    const data = makeData({
      contactId: "contact-review-correction",
      outreachDispo: "not_interested",
      aiDispositionReview: {
        id: "review-correction",
        status: "pending",
        disposition: "not_interested",
        reason: "AI classification",
        sourceInboundMessageId: "message-correction",
        createdAt: "2026-08-27T14:00:00.000Z",
      },
    });

    render(
      <InboxDetail
        data={data}
        assigneeEmails={{}}
        currentUserId="user-1"
        onBackToList={onBackToList}
      />,
    );

    await user.click(screen.getByTestId("dispo-not-interested"));
    expect(onBackToList).not.toHaveBeenCalled();

    await user.click(screen.getByTestId("dispo-wrong-number"));
    await waitFor(() => expect(onBackToList).toHaveBeenCalledOnce());
  });

  it("leaves Sandra Dispo after an appointment is booked", async () => {
    navigationSearch = "filter=dispo&thread=conv-contact-review-booked";
    const onBackToList = vi.fn();
    const user = userEvent.setup();
    const data = makeData({
      contactId: "contact-review-booked",
      outreachDispo: "nurture",
      aiDispositionReview: {
        id: "review-booked",
        status: "pending",
        disposition: "nurture",
        reason: "Homeowner requested a follow-up",
        sourceInboundMessageId: "message-booked",
        createdAt: "2026-08-27T14:00:00.000Z",
      },
    });

    render(
      <InboxDetail
        data={data}
        assigneeEmails={{}}
        currentUserId="user-1"
        onBackToList={onBackToList}
      />,
    );

    await user.click(screen.getByTestId("book-appointment"));
    expect(onBackToList).toHaveBeenCalledOnce();
  });

  it("Move to Lead promotes then opens the lead page", async () => {
    const user = userEvent.setup();
    const data = makeData({
      contactId: "contact-move-lead",
      propertyId: "prop-move",
      propertyStatus: "prospect",
      initialMessages: [],
    });

    render(
      <InboxDetail data={data} assigneeEmails={{}} currentUserId="user-1" />,
    );

    await user.click(screen.getByTestId("message-move-to-lead"));

    expect(moveMessageThreadToLeadMock).toHaveBeenCalledWith("prop-move");
    expect(pushCalls).toContain("/leads/prop-move");
  });

  it("header Open prospect opens a new window without promoting", async () => {
    const user = userEvent.setup();
    const data = makeData({
      contactId: "contact-header-move",
      propertyId: "prop-header-move",
      propertyStatus: "prospect",
      initialMessages: [],
    });

    render(
      <InboxDetail data={data} assigneeEmails={{}} currentUserId="user-1" />,
    );

    await user.click(screen.getByTestId("inbox-detail-open-lead"));

    expect(screen.getByTestId("inbox-detail-open-lead")).toHaveTextContent(
      "Open prospect",
    );
    expect(moveMessageThreadToLeadMock).not.toHaveBeenCalled();
    expect(window.open).toHaveBeenCalledWith(
      "/leads/prop-header-move",
      "_blank",
      "noopener,noreferrer",
    );
    expect(pushCalls).not.toContain("/leads/prop-header-move");
  });

  it("already-qualified rows open as leads while keeping outcome promotion disabled", async () => {
    const user = userEvent.setup();
    const data = makeData({
      contactId: "contact-open-lead",
      propertyId: "prop-open",
      propertyStatus: "new_lead",
      initialMessages: [],
    });

    render(
      <InboxDetail data={data} assigneeEmails={{}} currentUserId="user-1" />,
    );

    const moveToLead = screen.getByTestId("message-move-to-lead");
    expectSharedOutcomeControls({ moveToLeadDisabled: true });
    expect(screen.getByTestId("inbox-detail-open-lead")).toHaveTextContent(
      "Open lead",
    );
    expect(screen.getByTestId("inbox-detail-open-lead")).toBeEnabled();

    await user.click(moveToLead);

    expect(moveMessageThreadToLeadMock).not.toHaveBeenCalled();
    await user.click(screen.getByTestId("inbox-detail-open-lead"));
    expect(window.open).toHaveBeenCalledWith(
      "/leads/prop-open",
      "_blank",
      "noopener,noreferrer",
    );
  });

  it("Open in My Leads goes to the lead in the same tab", async () => {
    const user = userEvent.setup();
    const data = makeData({
      contactId: "contact-my-leads",
      propertyId: "prop-my-leads",
      propertyStatus: "new_lead",
      initialMessages: [],
    });

    render(
      <InboxDetail data={data} assigneeEmails={{}} currentUserId="user-1" />,
    );
    (window.open as unknown as { mockClear?: () => void }).mockClear?.();
    pushCalls.length = 0;

    await user.click(screen.getByTestId("inbox-detail-open-my-leads"));

    expect(pushCalls).toContain("/my-leads?lead=prop-my-leads");
    expect(window.open).not.toHaveBeenCalled();
  });

  it("disables Move to Lead when the same property refreshes from prospect to lead", () => {
    const prospectData = makeData({
      contactId: "contact-status-refresh",
      propertyId: "prop-status-refresh",
      propertyStatus: "prospect",
      initialMessages: [],
    });
    const leadData = {
      ...prospectData,
      propertyStatus: "new_lead",
    };

    const { rerender } = render(
      <InboxDetail
        data={prospectData}
        assigneeEmails={{}}
        currentUserId="user-1"
      />,
    );

    expectSharedOutcomeControls({ moveToLeadDisabled: false });
    expect(screen.getByTestId("inbox-detail-open-lead")).toBeEnabled();

    rerender(
      <InboxDetail
        data={leadData}
        assigneeEmails={{}}
        currentUserId="user-1"
      />,
    );

    expectSharedOutcomeControls({ moveToLeadDisabled: true });
    expect(screen.getByTestId("inbox-detail-open-lead")).toBeEnabled();
  });

  it("copies record, conversation, and active thread phone from the More menu", async () => {
    const user = userEvent.setup();
    const clipboard = vi.spyOn(navigator.clipboard, "writeText");
    const data = makeData({
      contactId: "contact-copy",
      propertyId: "prop-copy",
      threadId: "conv-copy",
      conversationId: "conv-copy",
      propertyStatus: "prospect",
      threadCustomerPhone: "+15550000002",
      threadBusinessPhone: "+18162804181",
      contactPhone: "+15550000002",
      replyToPhone: "+15550000002",
      initialMessages: [],
    });

    render(
      <InboxDetail data={data} assigneeEmails={{}} currentUserId="user-1" />,
    );

    await user.click(screen.getByTestId("inbox-detail-more"));
    await user.click(await screen.findByTestId("copy-record-link"));
    await user.click(screen.getByTestId("inbox-detail-more"));
    await user.click(await screen.findByTestId("copy-conversation-link"));
    await user.click(screen.getByTestId("inbox-detail-more"));
    await user.click(await screen.findByTestId("copy-phone-number"));

    await user.click(screen.getByTestId("inbox-detail-more"));
    expect(await screen.findByTestId("inbox-detail-phone")).toHaveTextContent(
      "Call (555) 000-0002",
    );

    expect(clipboard).toHaveBeenCalledWith(
      `${window.location.origin}/leads/prop-copy`,
    );
    expect(clipboard).toHaveBeenCalledWith(
      `${window.location.origin}/messages?thread=conv-copy`,
    );
    expect(clipboard).toHaveBeenCalledWith("+15550000002");
  });

  it("contact-only threads expose resolve and omit record actions", async () => {
    const user = userEvent.setup();
    const data = makeData({
      contactId: "contact-only",
      propertyId: null,
      propertyAddress: null,
      homeownerContactId: null,
      propertyStatus: null,
      threadCustomerPhone: "+15550000003",
      contactPhone: "+15550000003",
      replyToPhone: "+15550000003",
      initialMessages: [],
    });

    render(
      <InboxDetail data={data} assigneeEmails={{}} currentUserId="user-1" />,
    );

    expect(
      screen.queryByTestId("inbox-detail-open-lead"),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId("resolve-to-property-open")).toBeInTheDocument();

    await user.click(screen.getByTestId("inbox-detail-more"));

    expect(screen.queryByTestId("copy-record-link")).not.toBeInTheDocument();
    expect(
      await screen.findByTestId("copy-conversation-link"),
    ).toBeInTheDocument();
    expect(screen.getByTestId("copy-phone-number")).toBeInTheDocument();
  });

  it("does not reply from Messages when the visible thread phone is not saved on the contact", () => {
    const data = makeData({
      contactId: "contact-unsaved-thread-phone",
      propertyId: "prop-unsaved-thread-phone",
      homeownerContactId: "contact-unsaved-thread-phone",
      threadCustomerPhone: "+15550000004",
      contactPhone: "+15550000004",
      replyToPhone: null,
      initialMessages: [],
    });

    render(
      <InboxDetail data={data} assigneeEmails={{}} currentUserId="user-1" />,
    );

    expect(screen.queryByTestId("inline-reply")).not.toBeInTheDocument();
    expect(
      screen.getByText(
        /This thread number is not saved on the homeowner contact/i,
      ),
    ).toBeInTheDocument();
  });

  it("renders a permanent-DNC thread as read-only history with unsafe controls removed", async () => {
    const user = userEvent.setup();
    const data = makeData({
      contactId: "contact-locked",
      propertyId: "prop-locked",
      propertyStatus: "new_lead",
      isDncLocked: true,
      contactDoNotContact: true,
      contactSmsOptedOut: true,
      initialMessages: [
        makeMessage({
          id: "locked-history",
          body: "historical reply",
          direction: "inbound",
          contact_id: "contact-locked",
          property_id: "prop-locked",
          conversation_id: "conv-contact-locked",
        }),
      ],
    });

    render(
      <InboxDetail data={data} assigneeEmails={{}} currentUserId="user-1" />,
    );

    expect(screen.getByTestId("messages-permanent-dnc-lock")).toHaveTextContent(
      "PERMANENT DO NOT CONTACT",
    );
    expect(screen.getByTestId("message-stage-chip")).toHaveTextContent(
      "Historical · New Lead",
    );
    expect(screen.getByText("historical reply")).toBeInTheDocument();
    expect(
      screen.queryByTestId("assign-dropdown-trigger"),
    ).not.toBeInTheDocument();
    expect(screen.queryByTestId("dispo-wrong-number")).not.toBeInTheDocument();
    expect(screen.queryByTestId("inline-reply")).not.toBeInTheDocument();
    expect(
      screen.queryByTestId("inline-reply-restricted"),
    ).not.toBeInTheDocument();

    await user.click(screen.getByTestId("inbox-detail-more"));
    expect(screen.queryByTestId("inbox-detail-phone")).not.toBeInTheDocument();
    expect(
      await screen.findByTestId("copy-conversation-link"),
    ).toBeInTheDocument();
  });

  it("shows SMS opt-out as channel-specific and keeps non-SMS outcomes available", async () => {
    const user = userEvent.setup();
    const data = makeData({
      contactId: "contact-sms-optout",
      contactSmsOptedOut: true,
      outreachDispo: "opted_out",
    });

    render(
      <InboxDetail data={data} assigneeEmails={{}} currentUserId="user-1" />,
    );

    expect(
      screen.getByTestId("messages-contact-restriction"),
    ).toHaveTextContent("SMS disabled");
    expect(
      screen.getByTestId("messages-contact-restriction"),
    ).toHaveTextContent("not the permanent organization-wide DNC lock");
    expect(screen.getByTestId("inline-reply-restricted")).toBeInTheDocument();
    expect(screen.getByTestId("dispo-follow-up")).toBeInTheDocument();
    expect(screen.getByTestId("dispo-dnc")).not.toHaveClass(
      "bg-red-50",
    );
    expect(
      screen.queryByTestId("messages-permanent-dnc-lock"),
    ).not.toBeInTheDocument();

    await user.click(screen.getByTestId("inbox-detail-more"));
    expect(await screen.findByTestId("inbox-detail-phone")).toBeInTheDocument();
  });

  it("uses canonical consent and phone suppression for SMS without inventing a voice DNC", async () => {
    const user = userEvent.setup();
    const data = makeData({
      contactId: "contact-canonical-optout",
      smsConsentState: "opted_out",
      phoneSuppressed: true,
    });

    render(
      <InboxDetail data={data} assigneeEmails={{}} currentUserId="user-1" />,
    );

    expect(screen.queryByTestId("inline-reply")).not.toBeInTheDocument();
    expect(
      screen.getByTestId("messages-contact-restriction"),
    ).toHaveTextContent("canonical consent or phone suppression");
    await user.click(screen.getByTestId("inbox-detail-more"));
    expect(await screen.findByTestId("inbox-detail-phone")).toBeInTheDocument();
  });

  it("fails closed when authoritative SMS safety reads fail", async () => {
    const user = userEvent.setup();
    const data = makeData({
      contactId: "contact-safety-read-failed",
      smsConsentState: null,
      phoneSuppressed: null,
      smsSafetyReadFailed: true,
    });

    render(
      <InboxDetail data={data} assigneeEmails={{}} currentUserId="user-1" />,
    );

    expect(screen.queryByTestId("inline-reply")).not.toBeInTheDocument();
    expect(
      screen.getByTestId("messages-contact-restriction"),
    ).toHaveTextContent("could not be verified");
    await user.click(screen.getByTestId("inbox-detail-more"));
    expect(screen.queryByTestId("inbox-detail-phone")).not.toBeInTheDocument();
  });

  it("removes outreach outcomes and channel controls for a suppressed contact", async () => {
    const user = userEvent.setup();
    const data = makeData({
      contactId: "contact-suppressed",
      contactDoNotContact: true,
    });

    render(
      <InboxDetail data={data} assigneeEmails={{}} currentUserId="user-1" />,
    );

    expect(
      screen.getByTestId("messages-contact-restriction"),
    ).toHaveTextContent("outreach is blocked for this contact");
    expect(screen.queryByTestId("dispo-follow-up")).not.toBeInTheDocument();
    expect(screen.queryByTestId("inline-reply")).not.toBeInTheDocument();
    expect(screen.getByTestId("inline-reply-restricted")).toBeInTheDocument();

    await user.click(screen.getByTestId("inbox-detail-more"));
    expect(screen.queryByTestId("inbox-detail-phone")).not.toBeInTheDocument();
  });

  describe("outcome bar revalidation (no AI review)", () => {
    function renderDetail(onRevalidate: () => void, outreachDispo: string | null = null) {
      return render(
        <InboxDetail
          data={makeData({ contactId: "contact-revalidate", outreachDispo })}
          assigneeEmails={{}}
          currentUserId="user-1"
          onRevalidate={onRevalidate}
        />,
      );
    }

    it("revalidates the conversation after a successful SMS opt-out", async () => {
      const onRevalidate = vi.fn();
      const user = userEvent.setup();
      renderDetail(onRevalidate);
      await user.click(screen.getByTestId("dispo-more"));
      await user.click(await screen.findByTestId("dispo-opted-out"));
      await waitFor(() => expect(onRevalidate).toHaveBeenCalled());
    });

    it("reconciles a committed failure: new label, error toast, revalidation", async () => {
      setOutreachDispoMock.mockResolvedValueOnce({ ok: false, error: "Consent failed", committed: true });
      const onRevalidate = vi.fn();
      const user = userEvent.setup();
      renderDetail(onRevalidate);
      await user.click(screen.getByTestId("dispo-more"));
      await user.click(await screen.findByTestId("dispo-opted-out"));
      await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Consent failed"));
      expect(screen.getByText("SMS opted out")).toBeInTheDocument();
      expect(onRevalidate).toHaveBeenCalled();
    });

    it("revalidates again on an unchanged-outcome retry without touching review navigation", async () => {
      const onRevalidate = vi.fn();
      const onBackToList = vi.fn();
      const user = userEvent.setup();
      render(
        <InboxDetail
          data={makeData({ contactId: "contact-retry", outreachDispo: "opted_out" })}
          assigneeEmails={{}}
          currentUserId="user-1"
          onRevalidate={onRevalidate}
          onBackToList={onBackToList}
        />,
      );
      await user.click(screen.getByTestId("dispo-more"));
      await user.click(await screen.findByTestId("dispo-opted-out"));
      await waitFor(() => expect(onRevalidate).toHaveBeenCalledTimes(1));
      await user.click(screen.getByTestId("dispo-more"));
      await user.click(await screen.findByTestId("dispo-opted-out"));
      await waitFor(() => expect(onRevalidate).toHaveBeenCalledTimes(2));
      expect(onBackToList).not.toHaveBeenCalled();
    });
  });
});

describe("InboxDetail Call routing", () => {
  const callData = (): InboxDetailData => ({
    ...makeData({
      contactId: "contact-call",
      propertyId: "prop-call",
      threadId: "conv-call",
      conversationId: "conv-call",
      propertyStatus: "prospect",
      threadCustomerPhone: "+15550000002",
      contactPhone: "+15550000002",
      replyToPhone: "+15550000002",
      initialMessages: [],
    }),
    contactPhoneSlot: 2,
  });

  it("never offers Call with coach in Messages (the softphone cannot dial the thread number)", async () => {
    const user = userEvent.setup();
    render(
      <DialpadCallContext.Provider value={{ enabled: true, startCall: vi.fn() }}>
        <InboxDetail data={callData()} assigneeEmails={{}} currentUserId="user-1" />
      </DialpadCallContext.Provider>,
    );
    await user.click(screen.getByTestId("inbox-detail-more"));
    await screen.findByTestId("inbox-detail-phone");
    expect(screen.queryByText("Call with coach")).not.toBeInTheDocument();
  });

  it("keeps the tel: link when the thread number matches no saved slot, even with the route on", async () => {
    const user = userEvent.setup();
    const startCall = vi.fn();
    render(
      <DialpadCallContext.Provider value={{ enabled: true, startCall }}>
        <InboxDetail data={{ ...callData(), contactPhoneSlot: null }} assigneeEmails={{}} currentUserId="user-1" />
      </DialpadCallContext.Provider>,
    );
    await user.click(screen.getByTestId("inbox-detail-more"));
    expect(await screen.findByTestId("inbox-detail-phone")).toHaveAttribute("href", "tel:+15550000002");
    expect(startCall).not.toHaveBeenCalled();
  });

  it("keeps the phone-app link when the Dialpad route is off", async () => {
    const user = userEvent.setup();
    const startCall = vi.fn();
    render(
      <DialpadCallContext.Provider value={{ enabled: false, startCall }}>
        <InboxDetail data={callData()} assigneeEmails={{}} currentUserId="user-1" />
      </DialpadCallContext.Provider>,
    );
    await user.click(screen.getByTestId("inbox-detail-more"));
    const link = await screen.findByTestId("inbox-detail-phone");
    expect(link).toHaveAttribute("href", "tel:+15550000002");
    expect(startCall).not.toHaveBeenCalled();
  });

  it("places the call through Dialpad with property, contact and number slot when the route is on", async () => {
    const user = userEvent.setup();
    const startCall = vi.fn();
    render(
      <DialpadCallContext.Provider value={{ enabled: true, startCall }}>
        <InboxDetail data={callData()} assigneeEmails={{}} currentUserId="user-1" />
      </DialpadCallContext.Provider>,
    );
    await user.click(screen.getByTestId("inbox-detail-more"));
    await user.click(await screen.findByTestId("inbox-detail-phone"));
    expect(startCall).toHaveBeenCalledWith(
      expect.objectContaining({ propertyId: "prop-call", contactId: "contact-call", phoneSlot: 2, onFallback: expect.any(Function) }),
    );
  });
});

describe("InboxDetail Owns N houses badge", () => {
  const twoHouses = {
    count: 2,
    houses: [
      { propertyId: "prop-1", address: "1 Oak St, Kansas City, MO", assignedUserId: "user-1", isMine: true },
      { propertyId: "prop-9", address: "9 Elm St, Olathe, KS", assignedUserId: "rep-2", isMine: false },
    ],
  };
  beforeEach(() => {
    loadHousesMock.mockReset();
    replaceCalls.length = 0;
  });

  it("shows next to the homeowner's name, from one read, and lists another rep's lead", async () => {
    loadHousesMock.mockResolvedValue({ "contact-h": twoHouses });
    const data = makeData({ contactId: "contact-h", homeownerContactId: "contact-h", contactName: "Pat Lee" });
    render(<InboxDetail data={data} assigneeEmails={{}} currentUserId="user-1" />);
    const badge = await screen.findByRole("button", { name: "Owns 2 houses. Show Pat Lee's houses" });
    expect(loadHousesMock).toHaveBeenCalledTimes(1);
    expect(loadHousesMock).toHaveBeenCalledWith(["contact-h"]);
    expect(screen.getByRole("heading", { name: "Pat Lee" }).parentElement).toContainElement(badge);
    await userEvent.click(badge);
    expect(await screen.findByTestId("inbox-detail-houses-house-prop-9")).toHaveTextContent("another rep's lead");
    expect(screen.getByTestId("inbox-detail-houses-house-prop-1")).toHaveTextContent("This lead");
  });

  it("Escape closes the list without closing the conversation", async () => {
    loadHousesMock.mockResolvedValue({ "contact-h": twoHouses });
    const data = makeData({ contactId: "contact-h", homeownerContactId: "contact-h", contactName: "Pat Lee" });
    render(<InboxDetail data={data} assigneeEmails={{}} currentUserId="user-1" />);
    await userEvent.click(await screen.findByRole("button", { name: /Owns 2 houses/ }));
    await screen.findByTestId("inbox-detail-houses-list");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByTestId("inbox-detail-houses-list")).not.toBeInTheDocument());
    expect(screen.getByRole("button", { name: /Owns 2 houses/ })).toHaveAttribute("aria-expanded", "false");
    expect(replaceCalls).not.toContain("/messages");
  });

  it("is hidden when the homeowner owns one house", async () => {
    loadHousesMock.mockResolvedValue({ "contact-h": { count: 1, houses: twoHouses.houses.slice(0, 1) } });
    render(<InboxDetail data={makeData({ contactId: "contact-h", homeownerContactId: "contact-h" })} assigneeEmails={{}} currentUserId="user-1" />);
    await waitFor(() => expect(loadHousesMock).toHaveBeenCalled());
    expect(screen.queryByTestId("inbox-detail-houses")).not.toBeInTheDocument();
  });

  it("does not read or show it when the conversation is not with the homeowner", () => {
    render(<InboxDetail data={makeData({ contactId: "contact-x", homeownerContactId: "contact-h" })} assigneeEmails={{}} currentUserId="user-1" />);
    expect(loadHousesMock).not.toHaveBeenCalled();
    expect(screen.queryByTestId("inbox-detail-houses")).not.toBeInTheDocument();
  });
});

// The drip picker reads over GET; route it through the mocked server action so existing fixtures apply.
vi.mock("@/lib/sequences/drip-choices-client", async () => {
  const actions = await import("@/app/(dashboard)/sequences/actions");
  return { fetchDripChoices: () => actions.listDripChoices() };
});
