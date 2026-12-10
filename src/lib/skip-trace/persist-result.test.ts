import { describe, expect, it, vi } from "vitest";

import { normalizePhone, persistSkipTraceResult } from "./persist-result";
import type { SkipTraceResult } from "./types";

describe("normalizePhone", () => {
  it("prepends +1 to a bare 10-digit US number (Tracerfy's default)", () => {
    expect(normalizePhone("8167416576")).toBe("+18167416576");
  });

  it("prepends + to an 11-digit number starting with 1", () => {
    expect(normalizePhone("18167416576")).toBe("+18167416576");
  });

  it("keeps an already-E.164 number unchanged", () => {
    expect(normalizePhone("+18167416576")).toBe("+18167416576");
  });

  it("strips parentheses, dashes, dots, spaces", () => {
    expect(normalizePhone("(816) 741-6576")).toBe("+18167416576");
    expect(normalizePhone("816.741.6576")).toBe("+18167416576");
    expect(normalizePhone("816 741 6576")).toBe("+18167416576");
  });

  it("does not guess for non-US lengths", () => {
    // 7 digits — local form, can't infer country code
    expect(normalizePhone("7416576")).toBe("7416576");
    // 12 digits not starting with + or 1 — leave alone
    expect(normalizePhone("447911123456")).toBe("447911123456");
  });

  it("two equivalent inputs normalize to the same string (dedup safe)", () => {
    const a = normalizePhone("(816) 741-6576");
    const b = normalizePhone("8167416576");
    const c = normalizePhone("+1 816 741 6576");
    expect(a).toBe(b);
    expect(b).toBe(c);
  });
});

describe("persistSkipTraceResult DNC finalization", () => {
  it("returns a terminal DNC skip without touching contacts when DNC arrives after provider submit", async () => {
    const maybeSingle = vi.fn().mockResolvedValue({
      data: {
        id: "property-1",
        org_id: "org-1",
        homeowner_contact_id: "contact-1",
        is_dnc_locked: true,
      },
      error: null,
    });
    const builder = {
      select: vi.fn(() => builder),
      eq: vi.fn(() => builder),
      maybeSingle,
    };
    const from = vi.fn((table: string) => {
      expect(table).toBe("properties");
      return builder;
    });

    const outcome = await persistSkipTraceResult({ from } as never, "org-1", {
      propertyId: "property-1",
      hit: true,
      persons: [
        {
          firstName: "Late",
          lastName: "DNC",
          isOwner: true,
          phones: [
            { number: "8165550100", type: "Mobile", dnc: false, rank: 1 },
          ],
          emails: [],
        },
      ],
      creditsDeducted: 1,
      raw: {},
    });

    expect(outcome).toEqual({
      status: "dnc_skipped",
      phonesAdded: 0,
      emailsAdded: 0,
    });
    expect(from).toHaveBeenCalledTimes(1);
  });

  it("does not resolve a property outside the job organization", async () => {
    const maybeSingle = vi.fn().mockResolvedValue({ data: null, error: null });
    const builder = {
      select: vi.fn(() => builder),
      eq: vi.fn(() => builder),
      maybeSingle,
    };
    const from = vi.fn(() => builder);

    const outcome = await persistSkipTraceResult({ from } as never, "org-a", {
      propertyId: "org-b-property",
      hit: true,
      persons: [],
      creditsDeducted: 1,
      raw: {},
    });

    expect(outcome.status).toBe("property_not_found");
    expect(builder.eq).toHaveBeenCalledWith("id", "org-b-property");
    expect(builder.eq).toHaveBeenCalledWith("org_id", "org-a");
    expect(from).toHaveBeenCalledTimes(1);
  });

  it("checks every provider phone and treats a later lookup error as fatal", async () => {
    const propertyBuilder = chainWithMaybeSingle({
      data: {
        id: "property-1",
        org_id: "org-1",
        homeowner_contact_id: null,
        is_dnc_locked: false,
      },
      error: null,
    });
    const phoneLookups = [
      { data: [], error: null },
      { data: null, error: { message: "lookup unavailable" } },
    ];
    const phoneOr = vi.fn(() => Promise.resolve(phoneLookups.shift()));
    const contactBuilder = {
      select: vi.fn(() => contactBuilder),
      eq: vi.fn(() => contactBuilder),
      or: phoneOr,
    };
    const from = vi.fn((table: string) =>
      table === "properties" ? propertyBuilder : contactBuilder,
    );

    await expect(
      persistSkipTraceResult({ from } as never, "org-1", {
        propertyId: "property-1",
        hit: true,
        persons: [
          {
            isOwner: true,
            phones: [
              { number: "8165550101", type: "Mobile", dnc: false, rank: 1 },
              { number: "8165550102", type: "Mobile", dnc: false, rank: 2 },
            ],
            emails: [],
          },
        ],
        creditsDeducted: 1,
        raw: {},
      }),
    ).rejects.toThrow(
      "contact phone lookup failed for +18165550102: lookup unavailable",
    );
    expect(phoneOr).toHaveBeenCalledTimes(2);
  });

  it("ratchets every plausible contact and reports ambiguity without guessing a property link", async () => {
    const propertyBuilder = chainWithMaybeSingle({
      data: {
        id: "property-1",
        org_id: "org-1",
        homeowner_contact_id: null,
        is_dnc_locked: false,
      },
      error: null,
    });
    const phoneResults = [
      { data: [{ id: "contact-clean" }], error: null },
      { data: [{ id: "contact-dnc" }], error: null },
    ];
    const ratchetedIds: string[] = [];
    const from = vi.fn((table: string) => {
      if (table === "properties") return propertyBuilder;
      const builder: Record<string, ReturnType<typeof vi.fn>> = {};
      builder.select = vi.fn((columns: string) => {
        if (columns === "id" && !builder.update.mock.calls.length) {
          return builder;
        }
        return builder;
      });
      builder.eq = vi.fn((column: string, value: unknown) => {
        if (column === "id") ratchetedIds.push(String(value));
        return builder;
      });
      builder.or = vi.fn(() => Promise.resolve(phoneResults.shift()));
      builder.update = vi.fn(() => builder);
      // A ratchet's terminal select returns exactly one row.
      builder.select = vi.fn((columns: string) =>
        builder.update.mock.calls.length && columns === "id"
          ? Promise.resolve({ data: [{ id: "confirmed" }], error: null })
          : builder,
      );
      return builder;
    });

    const outcome = await persistSkipTraceResult({ from } as never, "org-1", {
      propertyId: "property-1",
      hit: true,
      persons: [
        {
          isOwner: true,
          phones: [
            { number: "8165550201", type: "Mobile", dnc: false, rank: 1 },
            { number: "8165550202", type: "Mobile", dnc: true, rank: 2 },
          ],
          emails: [],
        },
      ],
      creditsDeducted: 1,
      raw: {},
    });

    expect(outcome).toEqual({
      status: "dnc_contact_ambiguous",
      ambiguousContactIds: ["contact-clean", "contact-dnc"],
      phonesAdded: 0,
      emailsAdded: 0,
    });
    expect(ratchetedIds).toEqual(["contact-dnc"]);
    expect(from).toHaveBeenCalledWith("contacts");
  });

  it("does not report DNC success when a zero-row ratchet is followed by a missing contact", async () => {
    const propertyBuilder = chainWithMaybeSingle({
      data: {
        id: "property-1",
        org_id: "org-1",
        homeowner_contact_id: "contact-1",
        is_dnc_locked: false,
      },
      error: null,
    });
    const contactCalls = [
      contactPhoneLookup([{ id: "contact-1" }]),
      chainWithMaybeSingle({ data: { do_not_contact: false }, error: null }),
      contactUpdateResult([]),
      chainWithMaybeSingle({ data: null, error: null }),
    ];
    const from = vi.fn((table: string) =>
      table === "properties" ? propertyBuilder : contactCalls.shift(),
    );

    await expect(
      persistSkipTraceResult({ from } as never, "org-1", {
        propertyId: "property-1",
        hit: true,
        persons: [
          {
            isOwner: true,
            phones: [
              { number: "8165550301", type: "Mobile", dnc: true, rank: 1 },
            ],
            emails: [],
          },
        ],
        creditsDeducted: 1,
        raw: {},
      }),
    ).rejects.toThrow("contact disappeared before the write was confirmed");
  });
});

describe("persistSkipTraceResult respects a chosen main number", () => {
  const MAIN = "+18165550102";
  const OTHER_MOBILE = "+18165550103";

  type ContactState = {
    phone_1: string | null;
    phone_1_type: string;
    phone_2: string | null;
    phone_2_type: string;
    phone_3: string | null;
    phone_3_type: string;
    main_phone_e164: string | null;
  };

  function run(
    contact: ContactState,
    opts: { updateRows?: Array<{ id: string }> } = {},
  ) {
    const propertyBuilder = chainWithMaybeSingle({
      data: {
        id: "property-1",
        org_id: "org-1",
        homeowner_contact_id: "contact-1",
        is_dnc_locked: false,
      },
      error: null,
    });
    const writes: Array<Record<string, unknown>> = [];
    const guards: Array<[string, string, unknown]> = [];
    const from = vi.fn((table: string) => {
      if (table === "properties") return propertyBuilder;
      if (table !== "contacts") throw new Error(`unexpected table ${table}`);
      const builder: Record<string, ReturnType<typeof vi.fn>> = {};
      let updating = false;
      builder.select = vi.fn(() =>
        updating
          ? Promise.resolve({
              data: opts.updateRows ?? [{ id: "contact-1" }],
              error: null,
            })
          : builder,
      );
      builder.eq = vi.fn((column: string, value: unknown) => {
        if (updating) guards.push(["eq", column, value]);
        return builder;
      });
      builder.is = vi.fn((column: string, value: unknown) => {
        if (updating) guards.push(["is", column, value]);
        return builder;
      });
      builder.or = vi.fn(() =>
        Promise.resolve({ data: [{ id: "contact-1" }], error: null }),
      );
      builder.update = vi.fn((values: Record<string, unknown>) => {
        updating = true;
        writes.push(values);
        return builder;
      });
      builder.maybeSingle = vi.fn(() =>
        Promise.resolve({
          data: {
            ...contact,
            email: null,
            first_name: "T",
            last_name: "T",
            do_not_contact: false,
          },
          error: null,
        }),
      );
      return builder;
    });
    return { from, writes, guards };
  }

  const trace: SkipTraceResult = {
    propertyId: "property-1",
    hit: true,
    persons: [
      {
        isOwner: true,
        // A known mobile the trace would normally promote over a landline.
        phones: [
          { number: "8165550103", type: "Mobile", dnc: false, rank: 1 },
          { number: "8165550104", type: "Landline", dnc: false, rank: 2 },
        ],
        emails: [],
      },
    ],
    creditsDeducted: 1,
    raw: {},
  };

  it("keeps a chosen landline in slot 1 instead of promoting a mobile over it", async () => {
    const { from, writes } = run({
      phone_1: MAIN,
      phone_1_type: "landline",
      phone_2: null,
      phone_2_type: "unknown",
      phone_3: null,
      phone_3_type: "unknown",
      main_phone_e164: MAIN,
    });
    await persistSkipTraceResult({ from } as never, "org-1", trace);
    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatchObject({
      phone_1: MAIN,
      phone_1_type: "landline",
      phone_2: OTHER_MOBILE,
      phone_2_type: "mobile",
    });
  });

  it("without a chosen number the old behaviour is unchanged: the mobile is promoted over a landline", async () => {
    const { from, writes } = run({
      phone_1: MAIN,
      phone_1_type: "landline",
      phone_2: null,
      phone_2_type: "unknown",
      phone_3: null,
      phone_3_type: "unknown",
      main_phone_e164: null,
    });
    await persistSkipTraceResult({ from } as never, "org-1", trace);
    expect(writes[0]).toMatchObject({
      phone_1: OTHER_MOBILE,
      phone_1_type: "mobile",
      phone_2: MAIN,
      phone_2_type: "landline",
    });
  });

  it("writes only if phone_1 is still the value it read (compare-and-set)", async () => {
    const { from, guards } = run({
      phone_1: MAIN,
      phone_1_type: "landline",
      phone_2: null,
      phone_2_type: "unknown",
      phone_3: null,
      phone_3_type: "unknown",
      main_phone_e164: MAIN,
    });
    await persistSkipTraceResult({ from } as never, "org-1", trace);
    expect(guards).toContainEqual(["eq", "phone_1", MAIN]);
  });

  it("guards an empty phone_1 with is-null", async () => {
    const { from, guards } = run({
      phone_1: null,
      phone_1_type: "unknown",
      phone_2: null,
      phone_2_type: "unknown",
      phone_3: null,
      phone_3_type: "unknown",
      main_phone_e164: null,
    });
    await persistSkipTraceResult({ from } as never, "org-1", trace);
    expect(guards).toContainEqual(["is", "phone_1", null]);
  });

  it("fails loudly, writing nothing from the stale snapshot, when phone_1 changed under it", async () => {
    const { from } = run(
      {
        phone_1: MAIN,
        phone_1_type: "landline",
        phone_2: null,
        phone_2_type: "unknown",
        phone_3: null,
        phone_3_type: "unknown",
        main_phone_e164: MAIN,
      },
      { updateRows: [] },
    );
    await expect(
      persistSkipTraceResult({ from } as never, "org-1", trace),
    ).rejects.toThrow("write was not confirmed");
  });

  it("also guards the main-number marker it read (is-null when none, equals when set)", async () => {
    const base = {
      phone_1: MAIN,
      phone_1_type: "landline",
      phone_2: null,
      phone_2_type: "unknown",
      phone_3: null,
      phone_3_type: "unknown",
    };
    const marked = run({ ...base, main_phone_e164: MAIN });
    await persistSkipTraceResult({ from: marked.from } as never, "org-1", trace);
    expect(marked.guards).toContainEqual(["eq", "main_phone_e164", MAIN]);
    const unmarked = run({ ...base, main_phone_e164: null });
    await persistSkipTraceResult({ from: unmarked.from } as never, "org-1", trace);
    expect(unmarked.guards).toContainEqual(["is", "main_phone_e164", null]);
  });

  describe("when a person presses Make main number between the trace's read and its write", () => {
    type Row = ContactState & { id: string; org_id: string; email: null; first_name: string; last_name: string; do_not_contact: boolean };

    /** A contacts table that applies the guards to its CURRENT row, so a change made between read and write is felt. */
    function statefulRun(initial: ContactState, interleave: (row: Row, writeNumber: number) => void) {
      const row: Row = { id: "contact-1", org_id: "org-1", ...initial, email: null, first_name: "T", last_name: "T", do_not_contact: false };
      const propertyBuilder = chainWithMaybeSingle({
        data: { id: "property-1", org_id: "org-1", homeowner_contact_id: "contact-1", is_dnc_locked: false },
        error: null,
      });
      const applied: Array<Record<string, unknown>> = [];
      let writeAttempts = 0;
      const from = vi.fn((table: string) => {
        if (table === "properties") return propertyBuilder;
        if (table !== "contacts") throw new Error(`unexpected table ${table}`);
        const guards: Array<["eq" | "is", string, unknown]> = [];
        let pending: Record<string, unknown> | null = null;
        const builder: Record<string, ReturnType<typeof vi.fn>> = {};
        builder.select = vi.fn(() => {
          if (!pending) return builder;
          writeAttempts += 1;
          interleave(row, writeAttempts);
          const matches = guards.every(([kind, column, value]) => {
            const current = (row as Record<string, unknown>)[column];
            return kind === "is" ? current === null : current === value;
          });
          if (!matches) return Promise.resolve({ data: [], error: null });
          Object.assign(row, pending);
          applied.push(pending);
          return Promise.resolve({ data: [{ id: "contact-1" }], error: null });
        });
        builder.eq = vi.fn((column: string, value: unknown) => {
          if (pending) guards.push(["eq", column, value]);
          return builder;
        });
        builder.is = vi.fn((column: string, value: unknown) => {
          if (pending) guards.push(["is", column, value]);
          return builder;
        });
        builder.or = vi.fn(() => Promise.resolve({ data: [{ id: "contact-1" }], error: null }));
        builder.update = vi.fn((values: Record<string, unknown>) => {
          pending = values;
          return builder;
        });
        builder.maybeSingle = vi.fn(() => Promise.resolve({ data: { ...row }, error: null }));
        return builder;
      });
      return { from, row, applied, attempts: () => writeAttempts };
    }

    const landlineMain: ContactState = {
      phone_1: MAIN,
      phone_1_type: "landline",
      phone_2: null,
      phone_2_type: "unknown",
      phone_3: null,
      phone_3_type: "unknown",
      main_phone_e164: null,
    };

    it("recomputes once from the fresh contact and then keeps the chosen number in slot 1", async () => {
      // The person marks the number already in slot 1 as main. phone_1 is unchanged, so only the marker guard can catch it.
      const harness = statefulRun(landlineMain, (row, n) => {
        if (n === 1) row.main_phone_e164 = MAIN;
      });
      const outcome = await persistSkipTraceResult({ from: harness.from } as never, "org-1", trace);
      expect(outcome.status).not.toBe("error");
      expect(harness.attempts()).toBe(2);
      expect(harness.applied).toHaveLength(1);
      expect(harness.applied[0]).toMatchObject({ phone_1: MAIN, phone_1_type: "landline", phone_2: OTHER_MOBILE });
      expect(harness.row.main_phone_e164).toBe(MAIN);
    });

    it("throws (writing nothing stale) only if it loses the race a second time", async () => {
      let flip = 0;
      const harness = statefulRun(landlineMain, (row) => {
        flip += 1;
        row.main_phone_e164 = flip % 2 === 1 ? MAIN : null;
      });
      await expect(
        persistSkipTraceResult({ from: harness.from } as never, "org-1", trace),
      ).rejects.toThrow("write was not confirmed");
      expect(harness.applied).toHaveLength(0);
      expect(harness.attempts()).toBe(2);
    });
  });
});

function chainWithMaybeSingle(result: unknown) {
  const builder: Record<string, ReturnType<typeof vi.fn>> = {};
  builder.select = vi.fn(() => builder);
  builder.eq = vi.fn(() => builder);
  builder.maybeSingle = vi.fn(() => Promise.resolve(result));
  return builder;
}

function contactPhoneLookup(data: Array<{ id: string }>) {
  const builder: Record<string, ReturnType<typeof vi.fn>> = {};
  builder.select = vi.fn(() => builder);
  builder.eq = vi.fn(() => builder);
  builder.or = vi.fn(() => Promise.resolve({ data, error: null }));
  return builder;
}

function contactUpdateResult(data: Array<{ id: string }>) {
  const builder: Record<string, ReturnType<typeof vi.fn>> = {};
  builder.update = vi.fn(() => builder);
  builder.eq = vi.fn(() => builder);
  builder.select = vi.fn(() => Promise.resolve({ data, error: null }));
  return builder;
}
