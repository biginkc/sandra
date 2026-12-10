import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  setMainPhone: vi.fn(),
  refresh: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: { success: mocks.toastSuccess, error: mocks.toastError } }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mocks.refresh }) }));
vi.mock("./main-phone-actions", () => ({ setMainPhone: mocks.setMainPhone }));

import { LeadPhoneNumbers, type LeadPhoneSlot } from "./lead-phone-numbers";

const A: LeadPhoneSlot = { slot: 1, phone: "+18165550101", type: "mobile" };
const B: LeadPhoneSlot = { slot: 2, phone: "+18165550102", type: "landline" };
const C: LeadPhoneSlot = { slot: 3, phone: "(816) 555-0103", type: "unknown" };

function renderBlock(numbers: LeadPhoneSlot[], mainPhoneE164: string | null = null, disabled = false) {
  return render(<LeadPhoneNumbers propertyId="p1" numbers={numbers} mainPhoneE164={mainPhoneE164} disabled={disabled} />);
}

const ok = (over: Record<string, unknown> = {}) => ({
  ok: true,
  changed: true,
  added: false,
  fromSlot: 2,
  replacedSlot: null,
  propertyIds: ["p1"],
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.setMainPhone.mockResolvedValue(ok());
});

describe("LeadPhoneNumbers", () => {
  it("lists every saved number with its type", () => {
    renderBlock([A, B, C]);
    expect(screen.getByTestId("lead-phone-number-1")).toHaveTextContent("(816) 555-0101");
    expect(screen.getByTestId("lead-phone-type-1")).toHaveTextContent("Mobile");
    expect(screen.getByTestId("lead-phone-type-2")).toHaveTextContent("Landline");
    expect(screen.getByTestId("lead-phone-type-3")).toHaveTextContent("Type not checked");
  });

  it("shows the Main number badge only on the marked number; every other number, and slot 1 when nothing is marked, has the button", () => {
    renderBlock([A, B, C], "+18165550102");
    expect(screen.getAllByTestId("lead-main-number-badge")).toHaveLength(1);
    expect(screen.getByTestId("lead-phone-number-2")).toHaveTextContent("Main number");
    expect(screen.queryByTestId("lead-make-main-2")).toBeNull();
    expect(screen.getByTestId("lead-make-main-1")).toHaveTextContent("Make main number");
    expect(screen.getByTestId("lead-make-main-3")).toHaveTextContent("Make main number");
  });

  it("with no marker, slot 1 is not called main and offers Make main number", () => {
    renderBlock([A, B]);
    expect(screen.queryByTestId("lead-main-number-badge")).toBeNull();
    expect(screen.getByTestId("lead-make-main-1")).toBeInTheDocument();
    expect(screen.getByTestId("lead-make-main-2")).toBeInTheDocument();
  });

  it("Make main number sends the saved number, no replace slot, then reports and refreshes", async () => {
    renderBlock([A, B]);
    fireEvent.click(screen.getByTestId("lead-make-main-2"));
    await waitFor(() => expect(mocks.setMainPhone).toHaveBeenCalledWith("p1", "+18165550102", null));
    expect(await screen.findByTestId("lead-phone-numbers-notice")).toHaveTextContent("Main number changed.");
    expect(mocks.toastSuccess).toHaveBeenCalled();
    expect(mocks.refresh).toHaveBeenCalled();
  });

  it("shows the plain sentence for a refusal and does not refresh as if it worked", async () => {
    mocks.setMainPhone.mockResolvedValue({ ok: false, code: "NUMBER_DNC" });
    renderBlock([A, B]);
    fireEvent.click(screen.getByTestId("lead-make-main-2"));
    expect(await screen.findByRole("alert")).toHaveTextContent("That number is on the do-not-contact list");
    expect(mocks.toastError).toHaveBeenCalled();
    expect(mocks.refresh).not.toHaveBeenCalled();
  });

  it("Add number sends what was typed with no replace slot while a slot is free, and clears the box", async () => {
    mocks.setMainPhone.mockResolvedValue(ok({ added: true, fromSlot: null }));
    renderBlock([A, B]);
    expect(screen.queryByTestId("lead-replace-number-select")).toBeNull();
    const input = screen.getByTestId("lead-add-number-input") as HTMLInputElement;
    expect(screen.getByTestId("lead-add-number-submit")).toBeDisabled();
    fireEvent.change(input, { target: { value: "(816) 555-0199" } });
    fireEvent.click(screen.getByTestId("lead-add-number-submit"));
    await waitFor(() => expect(mocks.setMainPhone).toHaveBeenCalledWith("p1", "(816) 555-0199", null));
    expect(await screen.findByTestId("lead-phone-numbers-notice")).toHaveTextContent("Number added and set as the main number.");
    await waitFor(() => expect(input.value).toBe(""));
  });

  it("with three numbers saved, Add number requires choosing which to replace and sends that number", async () => {
    renderBlock([A, B, C], "+18165550101");
    const select = screen.getByTestId("lead-replace-number-select") as HTMLSelectElement;
    expect(select.required).toBe(true);
    fireEvent.change(screen.getByTestId("lead-add-number-input"), { target: { value: "8165550199" } });
    fireEvent.click(screen.getByTestId("lead-add-number-submit"));
    // The required select blocks the submit: nothing is sent until a number to replace is chosen.
    expect(mocks.setMainPhone).not.toHaveBeenCalled();

    fireEvent.change(select, { target: { value: C.phone } });
    fireEvent.click(screen.getByTestId("lead-add-number-submit"));
    await waitFor(() => expect(mocks.setMainPhone).toHaveBeenCalledWith("p1", "8165550199", C.phone));
  });

  it("a stale replacement is explained in plain words and the page is refreshed", async () => {
    mocks.setMainPhone.mockResolvedValue({ ok: false, code: "REPLACE_STALE" });
    renderBlock([A, B, C], "+18165550101");
    fireEvent.change(screen.getByTestId("lead-add-number-input"), { target: { value: "8165550199" } });
    fireEvent.change(screen.getByTestId("lead-replace-number-select"), { target: { value: B.phone } });
    fireEvent.click(screen.getByTestId("lead-add-number-submit"));
    expect(await screen.findByRole("alert")).toHaveTextContent("The saved numbers changed. Check them and try again.");
    expect(mocks.refresh).toHaveBeenCalled();
  });

  it("an 'already main' answer is reported, not dressed up as a change", async () => {
    mocks.setMainPhone.mockResolvedValue(ok({ changed: false }));
    renderBlock([A, B]);
    fireEvent.click(screen.getByTestId("lead-make-main-1"));
    expect(await screen.findByTestId("lead-phone-numbers-notice")).toHaveTextContent("already the main number");
  });

  it("a thrown action is a generic error and nothing claims success", async () => {
    mocks.setMainPhone.mockRejectedValue(new Error("network"));
    renderBlock([A, B]);
    fireEvent.click(screen.getByTestId("lead-make-main-2"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Nothing was changed");
    expect(mocks.toastSuccess).not.toHaveBeenCalled();
  });

  it("shows the reason in plain words when the controls are off for a missing homeowner contact", () => {
    render(
      <LeadPhoneNumbers
        propertyId="p1"
        numbers={[A]}
        mainPhoneE164={null}
        disabled
        disabledReason="This lead has no saved homeowner contact, so numbers can't be changed here."
      />,
    );
    expect(screen.getByTestId("lead-phone-numbers-disabled-reason")).toHaveTextContent("no saved homeowner contact");
    expect(screen.getByTestId("lead-make-main-1")).toBeDisabled();
    expect(screen.getByTestId("lead-add-number-submit")).toBeDisabled();
  });

  it("when disabled (practice lead), every control is off and nothing is sent", () => {
    renderBlock([A, B], null, true);
    expect(screen.getByTestId("lead-make-main-1")).toBeDisabled();
    expect(screen.getByTestId("lead-make-main-2")).toBeDisabled();
    expect(screen.getByTestId("lead-add-number-input")).toBeDisabled();
    fireEvent.click(screen.getByTestId("lead-make-main-2"));
    expect(mocks.setMainPhone).not.toHaveBeenCalled();
  });

  it("no saved numbers: says so and still lets a number be added", () => {
    renderBlock([]);
    expect(screen.getByTestId("lead-phone-numbers-empty")).toBeInTheDocument();
    expect(screen.getByTestId("lead-add-number-input")).toBeInTheDocument();
  });
});
