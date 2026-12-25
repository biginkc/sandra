import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  listFromNumbers: vi.fn(),
  sendSmsFromLead: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mocks.refresh }),
}));
vi.mock("../actions", () => ({
  listFromNumbers: mocks.listFromNumbers,
}));
vi.mock("../send-sms-stamped", () => ({
  sendSmsFromLeadStamped: mocks.sendSmsFromLead,
}));
vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    warning: vi.fn(),
    error: vi.fn(),
  },
}));

import { toast } from "sonner";
import { SmsComposer } from "./sms-composer";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.listFromNumbers.mockResolvedValue({
    ok: true,
    data: [
      {
        number: "+18163706846",
        ownerName: "Mel",
        ownerType: "user",
        status: "user",
      },
    ],
  });
});

describe("SmsComposer provider outcomes", () => {
  it("sends once when keyboard and click activate the composer in the same tick", async () => {
    mocks.sendSmsFromLead.mockResolvedValueOnce({
      ok: true,
      data: {
        outcome: {
          status: "provider_unknown",
          messageId: "attempted-message",
          error: "The provider did not return a definitive receipt.",
        },
      },
    });
    const user = userEvent.setup();
    render(
      <SmsComposer
        propertyId="property-1"
        homeownerContactId="contact-1"
        homeownerPhone="+18165550123"
        homeownerName="Homeowner"
      />,
    );

    await user.click(screen.getByRole("button", { name: "Send SMS" }));
    const composer = await screen.findByLabelText("Message");
    await user.type(composer, "Do not duplicate this message");
    const sendButton = screen.getByRole("button", { name: "Send now" });
    fireEvent.keyDown(composer, { key: "Enter", ctrlKey: true });
    fireEvent.click(sendButton);

    expect(mocks.sendSmsFromLead).toHaveBeenCalledOnce();
    await waitFor(() => expect(screen.getByText(/pending reconciliation/i)).toBeVisible());
    expect(screen.getByLabelText("Message")).toHaveValue("Do not duplicate this message");
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Send now" })).toBeDisabled(),
    );
  });

  it("preserves the draft and disables resend while provider reconciliation is pending", async () => {
    mocks.sendSmsFromLead.mockResolvedValueOnce({
      ok: true,
      data: {
        outcome: {
          status: "provider_unknown",
          messageId: "attempted-message",
          error: "The provider did not return a definitive receipt.",
        },
      },
    });
    const user = userEvent.setup();
    render(
      <SmsComposer
        propertyId="property-1"
        homeownerContactId="contact-1"
        homeownerPhone="+18165550123"
        homeownerName="Homeowner"
      />,
    );

    await user.click(screen.getByRole("button", { name: "Send SMS" }));
    const composer = await screen.findByLabelText("Message");
    await user.type(composer, "Keep this exact draft");
    await user.click(screen.getByRole("button", { name: "Send now" }));

    await waitFor(() => expect(mocks.sendSmsFromLead).toHaveBeenCalledOnce());
    expect(composer).toHaveValue("Keep this exact draft");
    expect(composer).toBeDisabled();
    expect(screen.getByRole("button", { name: "Send now" })).toBeDisabled();
    expect(screen.getByText(/pending reconciliation/i)).toBeVisible();
    expect(toast.warning).toHaveBeenCalledWith("Send pending reconciliation", {
      description:
        "The messaging provider did not provide a definitive receipt. Your draft is preserved. Review the thread before retrying to avoid a duplicate message.",
    });
    expect(mocks.refresh).not.toHaveBeenCalled();
  });
});

describe("SmsComposer automatic sender", () => {
  const KC = "+18165550145";
  const LOCAL = "+13175550101";
  const base = {
    propertyId: "property-1", homeownerContactId: "contact-1", homeownerPhone: "+18165550123",
    homeownerName: "Homeowner", preferredFromNumber: KC,
  };
  beforeEach(() => {
    mocks.listFromNumbers.mockResolvedValue({
      ok: true,
      data: [KC, LOCAL].map((number) => ({ number, ownerName: "BMH", ownerType: "user", status: "user" })),
    });
    mocks.sendSmsFromLead.mockResolvedValue({
      ok: true,
      data: { outcome: { status: "blocked_no_approved_sender", reason: "Cannot send." } },
    });
  });
  async function openAndType(ui: React.ReactElement) {
    const user = userEvent.setup();
    const view = render(ui);
    await user.click(screen.getByRole("button", { name: "Send SMS" }));
    await screen.findByRole("option", { name: /317/ });
    await user.type(screen.getByLabelText("Message"), "Mel with BMH");
    return { user, view };
  }

  it("flag off: submits the prefilled number exactly as today", async () => {
    const { user } = await openAndType(<SmsComposer {...base} />);
    expect(screen.getByLabelText("Send from")).toHaveValue(KC);
    await user.click(screen.getByRole("button", { name: "Send now" }));
    expect(mocks.sendSmsFromLead.mock.calls).toEqual([["property-1", "Mel with BMH", KC, false, "+18165550123"]]);
  });

  it("flag off: an empty picker is still filled with the first number", async () => {
    await openAndType(<SmsComposer {...base} preferredFromNumber={null} />);
    expect(screen.getByLabelText("Send from")).toHaveValue(KC);
  });

  it("untouched picker shows the automatic number and submits auto with no number", async () => {
    const { user, view } = await openAndType(<SmsComposer {...base} automaticSender={{ state: "auto", number: KC }} />);
    expect(screen.getByLabelText("Send from")).toHaveValue(KC);
    view.rerender(<SmsComposer {...base} automaticSender={{ state: "auto", number: LOCAL }} />);
    expect(screen.getByLabelText("Send from")).toHaveValue(LOCAL);
    await user.click(screen.getByRole("button", { name: "Queue" }));
    expect(mocks.sendSmsFromLead.mock.calls).toEqual([
      ["property-1", "Mel with BMH", null, true, "+18165550123", null, "auto"],
    ]);
  });

  it("a number the rep picks is submitted as explicit", async () => {
    const { user } = await openAndType(<SmsComposer {...base} automaticSender={{ state: "auto", number: LOCAL }} />);
    await user.selectOptions(screen.getByLabelText("Send from"), KC);
    await user.click(screen.getByRole("button", { name: "Send now" }));
    expect(mocks.sendSmsFromLead.mock.calls).toEqual([
      ["property-1", "Mel with BMH", KC, false, "+18165550123", null, "explicit"],
    ]);
  });

  it.each(["unavailable", "error"] as const)("%s: no number is preselected, an untouched submit shows the block, a pick works", async (state) => {
    const { user } = await openAndType(<SmsComposer {...base} automaticSender={{ state }} />);
    expect(screen.getByLabelText("Send from")).toHaveValue("");
    await user.click(screen.getByRole("button", { name: "Send now" }));
    expect(mocks.sendSmsFromLead).toHaveBeenLastCalledWith("property-1", "Mel with BMH", null, false, "+18165550123", null, "auto");
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("No approved sender", { description: "Cannot send." }));
    expect(screen.getByLabelText("Message")).toHaveValue("Mel with BMH");
    await user.selectOptions(screen.getByLabelText("Send from"), KC);
    await user.click(screen.getByRole("button", { name: "Send now" }));
    expect(mocks.sendSmsFromLead).toHaveBeenLastCalledWith("property-1", "Mel with BMH", KC, false, "+18165550123", null, "explicit");
  });
});
