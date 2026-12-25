import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";

const routerRefreshMock = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: routerRefreshMock }),
}));
vi.mock("../load-lead-vars", () => ({ loadLeadVars: vi.fn() }));
vi.mock("../send-sms-stamped", () => ({ sendSmsFromLeadStamped: vi.fn() }));
vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    warning: vi.fn(),
    error: vi.fn(),
  },
}));

import { sendSmsFromLeadStamped as sendSmsFromLead } from "../send-sms-stamped";
import { InlineReply } from "./inline-reply";

describe("<InlineReply /> disabled explanations", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("notifies the Messages resource owner exactly once after a double keyboard send", async () => {
    let finish!: (value: Awaited<ReturnType<typeof sendSmsFromLead>>) => void;
    vi.mocked(sendSmsFromLead).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const onSent = vi.fn();
    render(<InlineReply propertyId="property-1" homeownerContactId="contact-1" homeownerPhone="+18165550123" onSent={onSent} />);
    const composer = screen.getByLabelText("Reply to this lead");
    fireEvent.change(composer, { target: { value: "Owned test reply" } });
    act(() => {
      fireEvent.keyDown(composer, { key: "Enter", ctrlKey: true });
      fireEvent.keyDown(composer, { key: "Enter", ctrlKey: true });
    });
    expect(sendSmsFromLead).toHaveBeenCalledOnce();
    await act(async () => finish({ ok: true, data: { outcome: { status: "sent", messageId: "confirmed-message", externalId: "test-provider" } } } as Awaited<ReturnType<typeof sendSmsFromLead>>));
    expect(onSent).toHaveBeenCalledExactlyOnceWith("confirmed-message");
    expect(routerRefreshMock).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Reply to this lead")).toBe(composer);
    expect(composer).toHaveValue("");
  });

  it("stacks the send control at narrow widths instead of forcing overflow", () => {
    render(
      <InlineReply
        propertyId="property-1"
        homeownerContactId="contact-1"
        homeownerPhone="+18165550123"
      />,
    );

    expect(screen.getByTestId("inline-reply-send")).toHaveClass(
      "w-full",
      "sm:w-auto",
    );
  });

  it("renders an adjacent compact action with the send-safety explanation", () => {
    render(
      <InlineReply
        propertyId="property-1"
        homeownerContactId="contact-1"
        homeownerPhone="+18165550123"
        footerAction={<button type="button">Add note</button>}
      />,
    );

    expect(screen.getByRole("button", { name: "Add note" })).toBeVisible();
    expect(
      screen.getByText(/Sends immediately after Sandra checks/i),
    ).toBeVisible();
  });

  it("explains that a missing contact prevents a reply", () => {
    render(
      <InlineReply
        propertyId="property-1"
        homeownerContactId={null}
        homeownerPhone={null}
      />,
    );

    expect(screen.getByText(/No homeowner contact/i)).toBeVisible();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("shows the supplied phone restriction instead of a misleading generic error", () => {
    render(
      <InlineReply
        propertyId="property-1"
        homeownerContactId="contact-1"
        homeownerPhone={null}
        phoneUnavailableMessage="The saved number is a landline, so SMS is unavailable."
      />,
    );

    expect(screen.getByText(/saved number is a landline/i)).toBeVisible();
    expect(screen.queryByRole("button", { name: /send reply/i })).toBeNull();
  });

  it("sends immediately through the protected server path", async () => {
    const user = userEvent.setup();
    vi.mocked(sendSmsFromLead).mockResolvedValueOnce({
      ok: true,
      data: {
        outcome: {
          status: "sent",
          messageId: "message-1",
          externalId: "provider-1",
        },
      },
    } as Awaited<ReturnType<typeof sendSmsFromLead>>);

    render(
      <InlineReply
        propertyId="property-1"
        homeownerContactId="contact-1"
        homeownerPhone="+18165550123"
      />,
    );

    const composer = screen.getByLabelText("Reply to this lead");
    await user.type(composer, "Send this now");
    await user.click(screen.getByRole("button", { name: "Send reply" }));

    await waitFor(() => {
      expect(sendSmsFromLead).toHaveBeenCalledWith(
        "property-1",
        "Send this now",
        null,
        false,
        "+18165550123",
        null,
      );
    });
    expect(composer).toHaveValue("");
    expect(toast.success).toHaveBeenCalledWith("Message sent", {
      description: "Sent to (816) 555-0123.",
    });
    expect(routerRefreshMock).toHaveBeenCalledOnce();
  });

  it("preserves the exact draft when the provider rejects the send", async () => {
    const user = userEvent.setup();
    vi.mocked(sendSmsFromLead).mockResolvedValueOnce({
      ok: true,
      data: {
        outcome: {
          status: "provider_failed",
          error: "Provider rejected the message.",
        },
      },
    } as Awaited<ReturnType<typeof sendSmsFromLead>>);

    render(
      <InlineReply
        propertyId="property-1"
        homeownerContactId="contact-1"
        homeownerPhone="+18165550123"
      />,
    );

    const composer = screen.getByLabelText("Reply to this lead");
    await user.type(composer, "Keep this exact draft");
    await user.click(screen.getByRole("button", { name: "Send reply" }));

    await waitFor(() => expect(sendSmsFromLead).toHaveBeenCalledOnce());
    expect(composer).toHaveValue("Keep this exact draft");
    expect(toast.error).toHaveBeenCalledWith("Send not confirmed", {
      description:
        "Provider rejected the message. Check the thread before retrying to avoid a duplicate message.",
    });
    expect(routerRefreshMock).not.toHaveBeenCalled();
  });

  it("preserves the draft and disables resend while provider reconciliation is pending", async () => {
    const user = userEvent.setup();
    vi.mocked(sendSmsFromLead).mockResolvedValueOnce({
      ok: true,
      data: {
        outcome: {
          status: "provider_unknown",
          messageId: "attempted-message",
          error: "The provider did not return a definitive receipt.",
        },
      },
    } as Awaited<ReturnType<typeof sendSmsFromLead>>);

    render(
      <InlineReply
        propertyId="property-1"
        homeownerContactId="contact-1"
        homeownerPhone="+18165550123"
      />,
    );

    const composer = screen.getByLabelText("Reply to this lead");
    await user.type(composer, "Keep this pending-reconciliation draft");
    await user.click(screen.getByRole("button", { name: "Send reply" }));

    await waitFor(() => expect(sendSmsFromLead).toHaveBeenCalledOnce());
    expect(composer).toHaveValue("Keep this pending-reconciliation draft");
    expect(composer).toBeDisabled();
    expect(screen.getByRole("button", { name: "Send reply" })).toBeDisabled();
    expect(screen.getByText(/pending reconciliation/i)).toBeVisible();
    expect(toast.warning).toHaveBeenCalledWith("Send pending reconciliation", {
      description:
        "The messaging provider did not provide a definitive receipt. Your draft is preserved. Review the thread before retrying to avoid a duplicate message.",
    });
    expect(routerRefreshMock).not.toHaveBeenCalled();
  });

  it("preserves the exact draft and warns before retrying after a database error", async () => {
    const user = userEvent.setup();
    vi.mocked(sendSmsFromLead).mockResolvedValueOnce({
      ok: true,
      data: {
        outcome: {
          status: "db_error",
          error: "The delivery receipt could not be saved.",
        },
      },
    } as Awaited<ReturnType<typeof sendSmsFromLead>>);

    render(
      <InlineReply
        propertyId="property-1"
        homeownerContactId="contact-1"
        homeownerPhone="+18165550123"
      />,
    );

    const composer = screen.getByLabelText("Reply to this lead");
    await user.type(composer, "Keep this database-error draft");
    await user.click(screen.getByRole("button", { name: "Send reply" }));

    await waitFor(() => expect(sendSmsFromLead).toHaveBeenCalledOnce());
    expect(composer).toHaveValue("Keep this database-error draft");
    expect(toast.error).toHaveBeenCalledWith("Send not confirmed", {
      description:
        "The delivery receipt could not be saved. Check the thread before retrying to avoid a duplicate message.",
    });
    expect(routerRefreshMock).not.toHaveBeenCalled();
  });

  it("treats a lost action response as unconfirmed and preserves the draft", async () => {
    const user = userEvent.setup();
    vi.mocked(sendSmsFromLead).mockRejectedValueOnce(
      new Error("Network connection lost"),
    );

    render(
      <InlineReply
        propertyId="property-1"
        homeownerContactId="contact-1"
        homeownerPhone="+18165550123"
      />,
    );

    const composer = screen.getByLabelText("Reply to this lead");
    await user.type(composer, "Keep this ambiguous-result draft");
    await user.click(screen.getByRole("button", { name: "Send reply" }));

    await waitFor(() => expect(sendSmsFromLead).toHaveBeenCalledOnce());
    expect(composer).toHaveValue("Keep this ambiguous-result draft");
    expect(toast.error).toHaveBeenCalledWith("Send not confirmed", {
      description:
        "Sandra lost the send result. Check the thread before retrying to avoid a duplicate message.",
    });
    expect(routerRefreshMock).not.toHaveBeenCalled();
  });

  it("sends once from the keyboard shortcut and exposes the pending state", async () => {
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

    render(
      <InlineReply
        propertyId="property-1"
        homeownerContactId="contact-1"
        homeownerPhone="+18165550123"
      />,
    );

    const composer = screen.getByLabelText("Reply to this lead");
    const sendButton = screen.getByRole("button", { name: "Send reply" });
    await user.type(composer, "Keyboard send");
    await user.keyboard("{Control>}{Enter}{/Control}");

    await waitFor(() => expect(sendSmsFromLead).toHaveBeenCalledOnce());
    expect(sendSmsFromLead).toHaveBeenCalledWith(
      "property-1",
      "Keyboard send",
      null,
      false,
      "+18165550123",
      null,
    );
    expect(composer).toBeDisabled();
    expect(sendButton).toBeDisabled();
    expect(sendButton).toHaveTextContent("Sending…");

    await user.click(sendButton);
    expect(sendSmsFromLead).toHaveBeenCalledOnce();

    await act(async () => {
      resolveSend?.({
        ok: true,
        data: {
          outcome: {
            status: "sent",
            messageId: "keyboard-message",
            externalId: "keyboard-provider",
          },
        },
      } as Awaited<ReturnType<typeof sendSmsFromLead>>);
    });

    await waitFor(() => expect(composer).toHaveValue(""));
    expect(routerRefreshMock).toHaveBeenCalledOnce();
  });
  it("stamps the inbound shown when the draft started, not one that arrives mid-draft", async () => {
    const user = userEvent.setup();
    vi.mocked(sendSmsFromLead).mockResolvedValueOnce({
      ok: true,
      data: { outcome: { status: "sent", messageId: "message-1", externalId: "provider-1" } },
    } as Awaited<ReturnType<typeof sendSmsFromLead>>);
    const props = { propertyId: "property-1", homeownerContactId: "contact-1", homeownerPhone: "+18165550123" };
    const view = render(<InlineReply {...props} inboundMessageId="inbound-X" />);
    await user.type(screen.getByLabelText("Reply to this lead"), "Working on it");
    view.rerender(<InlineReply {...props} inboundMessageId="inbound-Y" />);
    await user.click(screen.getByRole("button", { name: "Send reply" }));
    await waitFor(() => {
      expect(sendSmsFromLead).toHaveBeenCalledWith("property-1", "Working on it", null, false, "+18165550123", "inbound-X");
    });
  });
});

describe("<InlineReply /> automatic sender", () => {
  const props = {
    propertyId: "property-1", homeownerContactId: "contact-1", homeownerPhone: "+18165550123",
    preferredFromNumber: "+18165550145",
  };
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(sendSmsFromLead).mockResolvedValue({
      ok: true,
      data: { outcome: { status: "blocked_no_approved_sender", reason: "Cannot send." } },
    } as Awaited<ReturnType<typeof sendSmsFromLead>>);
  });
  async function send() {
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Reply to this lead"), "Mel with BMH");
    await user.click(screen.getByRole("button", { name: "Send reply" }));
  }

  it("flag off: submits the page's number exactly as today", async () => {
    render(<InlineReply {...props} />);
    await send();
    expect(vi.mocked(sendSmsFromLead).mock.calls).toEqual([
      ["property-1", "Mel with BMH", "+18165550145", false, "+18165550123", null],
    ]);
  });

  it("flag on: shows the automatic number and submits auto with no number", async () => {
    render(<InlineReply {...props} automaticSender={{ state: "auto", number: "+13175550101" }} inboundMessageId="inbound-X" />);
    expect(screen.getByText("(317) 555-0101")).toBeVisible();
    await send();
    expect(vi.mocked(sendSmsFromLead).mock.calls).toEqual([
      ["property-1", "Mel with BMH", null, false, "+18165550123", "inbound-X", "auto"],
    ]);
  });

  it.each(["unavailable", "error"] as const)("%s: shows no number and reports the block", async (state) => {
    render(<InlineReply {...props} automaticSender={{ state }} />);
    expect(screen.queryByText("(816) 555-0145")).toBeNull();
    await send();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("No approved sender", { description: "Cannot send." }));
    expect(vi.mocked(sendSmsFromLead).mock.calls[0]).toContain("auto");
  });

  it("a caller's own sendAction is untouched", async () => {
    const sendAction = vi.fn().mockResolvedValue({ ok: true, data: { outcome: { status: "sent", messageId: "m1", externalId: "e1" } } });
    render(<InlineReply {...props} automaticSender={{ state: "error" }} sendAction={sendAction} />);
    await send();
    expect(sendAction.mock.calls).toEqual([["Mel with BMH", "+18165550123", null]]);
    expect(sendSmsFromLead).not.toHaveBeenCalled();
  });
});
