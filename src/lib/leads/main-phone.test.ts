import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ recordLeadEvents: vi.fn() }));
vi.mock("@/lib/events", () => ({
  LEAD_EVENT_TYPES: { MAIN_PHONE_CHANGED: "main_phone_changed" },
  recordLeadEvents: mocks.recordLeadEvents,
}));

import {
  isMarkedMainPhone,
  mainPhoneErrorText,
  phoneDigits10,
  setMainPhoneCore,
  MAIN_PHONE_ERROR_CODES,
} from "./main-phone";

const PROPERTY = "11111111-1111-4111-8111-111111111111";
const OTHER_PROPERTY = "22222222-2222-4222-8222-222222222222";
const ORG = "33333333-3333-4333-8333-333333333333";
const USER = "44444444-4444-4444-8444-444444444444";
const CONTACT = "55555555-5555-4555-8555-555555555555";
const NUMBER = "+18165550102";

function sessionClient(property: unknown, error: unknown = null) {
  const builder: Record<string, ReturnType<typeof vi.fn>> = {};
  builder.select = vi.fn(() => builder);
  builder.eq = vi.fn(() => builder);
  builder.maybeSingle = vi.fn(() => Promise.resolve({ data: property, error }));
  return { from: vi.fn(() => builder), builder };
}

function adminClient(rpcResult: { data?: unknown; error?: { message: string } | null }, linked = [{ id: PROPERTY }]) {
  const builder: Record<string, ReturnType<typeof vi.fn>> = {};
  builder.select = vi.fn(() => builder);
  builder.eq = vi.fn(() => builder);
  builder.is = vi.fn(() => Promise.resolve({ data: linked, error: null }));
  return {
    rpc: vi.fn(() => Promise.resolve({ data: rpcResult.data ?? null, error: rpcResult.error ?? null })),
    from: vi.fn(() => builder),
  };
}

const property = { id: PROPERTY, org_id: ORG, homeowner_contact_id: CONTACT };

function run(
  opts: {
    userId?: string | null;
    session?: ReturnType<typeof sessionClient>;
    admin?: ReturnType<typeof adminClient>;
    number?: string;
    replaceNumber?: string | null;
    propertyId?: string;
  } = {},
) {
  const admin = opts.admin ?? adminClient({ data: { changed: true, from_slot: 2, added: false, replaced_slot: null } });
  const session = opts.session ?? sessionClient(property);
  const promise = setMainPhoneCore(opts.propertyId ?? PROPERTY, opts.number ?? NUMBER, opts.replaceNumber ?? null, {
    getUserId: async () => (opts.userId === undefined ? USER : opts.userId),
    sessionClient: session as never,
    adminClient: admin as never,
  });
  return { promise, admin, session };
}

beforeEach(() => vi.clearAllMocks());

describe("setMainPhoneCore", () => {
  it("calls the database function with the session user, the lead's org, and nothing from the caller but the number and the number to replace", async () => {
    const { promise, admin } = run({ replaceNumber: "+18165550103" });
    await expect(promise).resolves.toMatchObject({ ok: true, changed: true, fromSlot: 2, added: false });
    expect(admin.rpc).toHaveBeenCalledWith("fn_set_contact_main_phone", {
      p_org_id: ORG,
      p_property_id: PROPERTY,
      p_e164: NUMBER,
      p_replace_e164: "+18165550103",
      p_actor: USER,
    });
  });

  it("records one event per property that shares the homeowner, with slots and flags only", async () => {
    const admin = adminClient(
      { data: { changed: true, from_slot: null, added: true, replaced_slot: 3 } },
      [{ id: PROPERTY }, { id: OTHER_PROPERTY }],
    );
    const result = await run({ admin }).promise;
    expect(result).toMatchObject({ ok: true, propertyIds: [PROPERTY, OTHER_PROPERTY] });
    expect(mocks.recordLeadEvents).toHaveBeenCalledTimes(1);
    const inputs = mocks.recordLeadEvents.mock.calls[0][0] as Array<Record<string, unknown>>;
    expect(inputs.map((i) => i.propertyId)).toEqual([PROPERTY, OTHER_PROPERTY]);
    for (const input of inputs) {
      expect(input).toMatchObject({
        actorType: "user",
        actorId: USER,
        eventType: "main_phone_changed",
        payload: { from_slot: null, added: true, replaced_slot: 3 },
      });
      expect(JSON.stringify(input)).not.toContain("+1816");
      expect(JSON.stringify(input)).not.toContain("5550102");
    }
  });

  it("records nothing when the number was already the main number", async () => {
    const admin = adminClient({ data: { changed: false, from_slot: 1, added: false, replaced_slot: null } });
    await expect(run({ admin }).promise).resolves.toMatchObject({ ok: true, changed: false });
    expect(mocks.recordLeadEvents).not.toHaveBeenCalled();
  });

  it("refuses a signed-out caller before touching the database", async () => {
    const { promise, admin, session } = run({ userId: null });
    await expect(promise).resolves.toEqual({ ok: false, code: "unauthenticated" });
    expect(session.from).not.toHaveBeenCalled();
    expect(admin.rpc).not.toHaveBeenCalled();
  });

  it("treats a lead the caller cannot read (another org's, or missing) as not found and never calls the function", async () => {
    const { promise, admin } = run({ session: sessionClient(null) });
    await expect(promise).resolves.toEqual({ ok: false, code: "not_found" });
    expect(admin.rpc).not.toHaveBeenCalled();
    await expect(run({ propertyId: "not-a-uuid" }).promise).resolves.toEqual({ ok: false, code: "not_found" });
  });

  it("rejects an empty or oversized number, or a blank number to replace, without a database call", async () => {
    for (const number of ["", "   ", "1".repeat(41)]) {
      const { promise, admin } = run({ number });
      await expect(promise).resolves.toEqual({ ok: false, code: "INVALID_NUMBER" });
      expect(admin.rpc).not.toHaveBeenCalled();
    }
    const { promise, admin } = run({ replaceNumber: "   " });
    await expect(promise).resolves.toEqual({ ok: false, code: "REPLACE_STALE" });
    expect(admin.rpc).not.toHaveBeenCalled();
  });

  it("maps every database refusal code, and anything else is a generic error", async () => {
    for (const code of MAIN_PHONE_ERROR_CODES) {
      const admin = adminClient({ error: { message: `MAIN_PHONE_${code}: reason` } });
      await expect(run({ admin }).promise).resolves.toEqual({ ok: false, code });
    }
    for (const message of ["connection reset", "MAIN_PHONE_SOMETHING_NEW: x", "permission denied"]) {
      const admin = adminClient({ error: { message } });
      await expect(run({ admin }).promise).resolves.toEqual({ ok: false, code: "error" });
    }
    expect(mocks.recordLeadEvents).not.toHaveBeenCalled();
  });

  it("a failed property read is a generic error", async () => {
    const { promise, admin } = run({ session: sessionClient(null, { message: "boom" }) });
    await expect(promise).resolves.toEqual({ ok: false, code: "error" });
    expect(admin.rpc).not.toHaveBeenCalled();
  });
});

describe("helpers", () => {
  it("compares numbers by their ten digits", () => {
    expect(phoneDigits10("(816) 555-0102")).toBe("8165550102");
    expect(phoneDigits10("+1 816 555 0102")).toBe("8165550102");
    expect(phoneDigits10("12345")).toBeNull();
    expect(isMarkedMainPhone("(816) 555-0102", "+18165550102")).toBe(true);
    expect(isMarkedMainPhone("(816) 555-0103", "+18165550102")).toBe(false);
    expect(isMarkedMainPhone("(816) 555-0102", null)).toBe(false);
    expect(isMarkedMainPhone(null, "+18165550102")).toBe(false);
  });

  it("every code has a one-sentence plain-English message with no phone number in it", () => {
    for (const code of [...MAIN_PHONE_ERROR_CODES, "unauthenticated", "not_found", "error"] as const) {
      const text = mainPhoneErrorText(code);
      expect(text.length).toBeGreaterThan(10);
      expect(text).not.toMatch(/MAIN_PHONE|\d{7}/);
    }
    expect(new Set(MAIN_PHONE_ERROR_CODES.map((c) => mainPhoneErrorText(c))).size).toBeGreaterThanOrEqual(8);
  });
});
