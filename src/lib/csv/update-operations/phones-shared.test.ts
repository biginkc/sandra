import { describe, expect, it, vi } from "vitest";

import { buildPhonesOp } from "./phones-shared";

const property = {
  id: "property-1",
  org_id: "org-1",
  homeowner_contact_id: "contact-1",
  agent_contact_id: null,
  status: "new_lead",
  is_dnc_locked: false,
  motivation_level: null,
  address: "1 Main St",
  address_normalized: "1 main st",
};

describe("phone update DNC write proof", () => {
  it("rejects a clean-phone update that affects zero rows", async () => {
    const contactCalls = [
      readResult({ do_not_contact: false }),
      updateResult([]),
    ];
    const op = buildPhonesOp("homeowner");

    const result = await op.apply(
      {
        supabase: { from: vi.fn(() => contactCalls.shift()) } as never,
        userId: null,
      },
      {
        rowIndex: 3,
        parsedRow: {
          Address: "1 Main St",
          "Phone 1": "8165550100",
          "Phone 1 Type": "Mobile",
        },
        property,
      },
      { dryRun: false },
    );

    expect(result).toMatchObject({
      kind: "rejected",
      reason: "db-error",
      detail: "Phone update affected 0 contacts; expected exactly one.",
    });
  });

  it("rejects a zero-row ratchet when the contact was concurrently deleted", async () => {
    const contactCalls = [
      readResult({ do_not_contact: false }),
      updateResult([]),
      readResult(null),
    ];
    const op = buildPhonesOp("homeowner");

    const result = await op.apply(
      {
        supabase: { from: vi.fn(() => contactCalls.shift()) } as never,
        userId: null,
      },
      {
        rowIndex: 4,
        parsedRow: {
          Address: "1 Main St",
          "Phone 1": "8165550100",
          "Phone 1 Type": "DO NOT CALL",
        },
        property,
      },
      { dryRun: false },
    );

    expect(result).toMatchObject({
      kind: "rejected",
      reason: "db-error",
      detail:
        "DNC ratchet was not confirmed because the contact no longer exists.",
    });
  });

  it("accepts a zero-row ratchet only when a reread proves DNC is already true", async () => {
    const contactCalls = [
      readResult({ do_not_contact: false }),
      updateResult([]),
      readResult({ do_not_contact: true }),
    ];
    const op = buildPhonesOp("homeowner");

    const result = await op.apply(
      {
        supabase: { from: vi.fn(() => contactCalls.shift()) } as never,
        userId: null,
      },
      {
        rowIndex: 0,
        parsedRow: {
          Address: "1 Main St",
          "Phone 1": "8165550100",
          "Phone 1 Type": "DO NOT CALL",
        },
        property,
      },
      { dryRun: false },
    );

    expect(result).toMatchObject({
      kind: "updated",
      after: { do_not_contact: true },
    });
  });

  it("reports an already-DNC repeat row as unchanged rather than a new update", async () => {
    const from = vi.fn(() => readResult({ do_not_contact: true }));
    const op = buildPhonesOp("homeowner");

    const result = await op.apply(
      { supabase: { from } as never, userId: null },
      {
        rowIndex: 0,
        parsedRow: {
          Address: "1 Main St",
          "Phone 1": "8165550100",
          "Phone 1 Type": "DO NOT CALL",
        },
        property,
      },
      { dryRun: false },
    );

    expect(result).toEqual({
      kind: "unchanged",
      rowIndex: 0,
      address: "1 Main St",
      reason: "no-change",
    });
    expect(from).toHaveBeenCalledTimes(1);
  });
});

describe("phone update respects a chosen main number", () => {
  const MAIN = "+18165550102";
  const row = (phone1: string) => ({
    rowIndex: 7,
    parsedRow: {
      Address: "1 Main St",
      "Phone 1": phone1,
      "Phone 1 Type": "Mobile",
    },
    property,
  });

  it("rejects a row that would change phone_1 when a main number was chosen, and writes nothing", async () => {
    const from = vi.fn(() =>
      readResult({ do_not_contact: false, main_phone_e164: MAIN }),
    );
    const result = await buildPhonesOp("homeowner").apply(
      { supabase: { from } as never, userId: null },
      row("8165550100"),
      { dryRun: false },
    );
    expect(result).toMatchObject({
      kind: "rejected",
      reason: "main-number-chosen",
    });
    expect(from).toHaveBeenCalledTimes(1);
  });

  it("rejects it in a dry run too", async () => {
    const from = vi.fn(() =>
      readResult({ do_not_contact: false, main_phone_e164: MAIN }),
    );
    const result = await buildPhonesOp("homeowner").apply(
      { supabase: { from } as never, userId: null },
      row("8165550100"),
      { dryRun: true },
    );
    expect(result).toMatchObject({ reason: "main-number-chosen" });
  });

  it("allows a row that writes the same main number, or leaves phone_1 blank", async () => {
    const calls = [
      readResult({ do_not_contact: false, main_phone_e164: MAIN }),
      updateResult([{ id: "contact-1" }]),
    ];
    const sameResult = await buildPhonesOp("homeowner").apply(
      { supabase: { from: vi.fn(() => calls.shift()) } as never, userId: null },
      row("(816) 555-0102"),
      { dryRun: false },
    );
    expect(sameResult.kind).toBe("updated");

    const blankCalls = [
      readResult({ do_not_contact: false, main_phone_e164: MAIN }),
      updateResult([{ id: "contact-1" }]),
    ];
    const blank = await buildPhonesOp("homeowner").apply(
      { supabase: { from: vi.fn(() => blankCalls.shift()) } as never, userId: null },
      {
        rowIndex: 8,
        parsedRow: {
          Address: "1 Main St",
          "Phone 1": "",
          "Phone 2": "8165550105",
          "Phone 2 Type": "Mobile",
        },
        property,
      },
      { dryRun: false },
    );
    expect(blank.kind).toBe("updated");
  });

  it("a contact with no chosen number behaves as before, and the write only lands while no choice exists", async () => {
    const update = updateResult([{ id: "contact-1" }]);
    const calls = [readResult({ do_not_contact: false, main_phone_e164: null }), update];
    const result = await buildPhonesOp("homeowner").apply(
      { supabase: { from: vi.fn(() => calls.shift()) } as never, userId: null },
      row("8165550100"),
      { dryRun: false },
    );
    expect(result.kind).toBe("updated");
    expect(update.is).toHaveBeenCalledWith("main_phone_e164", null);
  });

  it("when a main number existed at read time, the write only lands while the marker is still that number", async () => {
    const update = updateResult([{ id: "contact-1" }]);
    const calls = [readResult({ do_not_contact: false, main_phone_e164: MAIN }), update];
    const result = await buildPhonesOp("homeowner").apply(
      { supabase: { from: vi.fn(() => calls.shift()) } as never, userId: null },
      row("(816) 555-0102"),
      { dryRun: false },
    );
    expect(result.kind).toBe("updated");
    expect(update.eq).toHaveBeenCalledWith("main_phone_e164", MAIN);
    expect(update.is).not.toHaveBeenCalledWith("main_phone_e164", null);
  });

  it("when the marker changed between the read and the write, the row is not written and is reported like any lost race", async () => {
    // The guarded write matches zero rows because the marker no longer equals what was read.
    const update = updateResult([]);
    const calls = [readResult({ do_not_contact: false, main_phone_e164: MAIN }), update];
    const result = await buildPhonesOp("homeowner").apply(
      { supabase: { from: vi.fn(() => calls.shift()) } as never, userId: null },
      row("(816) 555-0102"),
      { dryRun: false },
    );
    expect(update.eq).toHaveBeenCalledWith("main_phone_e164", MAIN);
    expect(result).toMatchObject({
      kind: "rejected",
      reason: "db-error",
      detail: "Phone update affected 0 contacts; expected exactly one.",
    });
  });

  it("a row that leaves phone_1 alone does not take the marker guard", async () => {
    const update = updateResult([{ id: "contact-1" }]);
    const calls = [readResult({ do_not_contact: false, main_phone_e164: MAIN }), update];
    const result = await buildPhonesOp("homeowner").apply(
      { supabase: { from: vi.fn(() => calls.shift()) } as never, userId: null },
      {
        rowIndex: 8,
        parsedRow: { Address: "1 Main St", "Phone 1": "", "Phone 2": "8165550105", "Phone 2 Type": "Mobile" },
        property,
      },
      { dryRun: false },
    );
    expect(result.kind).toBe("updated");
    expect(update.eq).not.toHaveBeenCalledWith("main_phone_e164", MAIN);
    expect(update.is).not.toHaveBeenCalledWith("main_phone_e164", null);
  });
});

function readResult(
  data: { do_not_contact: boolean; main_phone_e164?: string | null } | null,
) {
  const builder: Record<string, ReturnType<typeof vi.fn>> = {};
  builder.select = vi.fn(() => builder);
  builder.eq = vi.fn(() => builder);
  builder.maybeSingle = vi.fn(() => Promise.resolve({ data, error: null }));
  return builder;
}

function updateResult(data: Array<{ id: string }>) {
  const builder: Record<string, ReturnType<typeof vi.fn>> = {};
  builder.update = vi.fn(() => builder);
  builder.eq = vi.fn(() => builder);
  builder.is = vi.fn(() => builder);
  builder.select = vi.fn(() => Promise.resolve({ data, error: null }));
  return builder;
}
