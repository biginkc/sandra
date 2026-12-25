import { beforeEach, describe, expect, it, vi } from "vitest";

import { reportError } from "@/lib/errors/report";
import { sendSmsToContact } from "@/lib/messaging/send";

import { processEnrollmentTick } from "./tick";

vi.mock("@/lib/errors/report", () => ({ reportError: vi.fn() }));
vi.mock("@/lib/messaging/send", () => ({
  sendSmsToContact: vi.fn(),
}));

beforeEach(() => vi.clearAllMocks());

/**
 * Minimal chainable/thenable query-builder stub — every chain method
 * returns itself, and the object resolves (via `.then` or `.maybeSingle()`)
 * to a fixed `{ data, error }`. Covers exactly the two round-trips
 * `processEnrollmentTick` makes before its outreach-dispo pause check:
 * `sequence_steps` (current step) and `properties` (status/dispo). The
 * pause branch itself only awaits a `sequence_enrollments` update without
 * reading the result, so any resolved value there is fine.
 */
function makeQueryResult(data: unknown, error: unknown = null) {
  const builder: Record<string, unknown> = {};
  const chain = () => builder;
  builder.select = chain;
  builder.eq = chain;
  builder.in = chain;
  builder.update = chain;
  builder.insert = chain;
  builder.order = chain;
  builder.limit = chain;
  builder.maybeSingle = () => Promise.resolve({ data, error });
  builder.single = () => Promise.resolve({ data, error });
  builder.then = (resolve: (v: { data: unknown; error: unknown }) => unknown) =>
    resolve({ data, error });
  return builder;
}

const STEP_ROW = {
  id: "step-1",
  step_index: 0,
  action_type: "send_sms",
  template_body: "hi",
  template_id: null,
  template_category: null,
  target_status: null,
  delay_after_previous_minutes: 60,
};

const BASE_ENROLLMENT = {
  id: "enrollment-1",
  org_id: "org-1",
  sequence_id: "seq-1",
  property_id: "property-1",
  contact_id: "contact-1",
  current_step_index: 0,
  enrolled_by_user_id: null,
  status: "active",
};

function makeClient(propertyRow: {
  status: string;
  state: string;
  address: string;
  outreach_dispo: string | null;
  is_dnc_locked?: boolean;
}) {
  const from = vi.fn((table: string) => {
    if (table === "sequence_steps") return makeQueryResult(STEP_ROW);
    if (table === "properties") return makeQueryResult(propertyRow);
    if (table === "sequence_enrollments") return makeQueryResult(null);
    // Not reached when the pause check fires first; when it doesn't (the
    // "does not pause" test), stop cleanly here rather than going deeper
    // into the send_sms path this suite isn't exercising.
    if (table === "sequence_step_runs") {
      return makeQueryResult(null, { message: "not exercised by this suite" });
    }
    throw new Error(`Unexpected table in test: ${table}`);
  });
  return { from } as never;
}

describe("processEnrollmentTick — outbound suppression boundary", () => {
  it("pauses before claiming or sending when the property is permanently locked", async () => {
    let capturedUpdate: unknown;
    const from = vi.fn((table: string) => {
      if (table === "sequence_steps") return makeQueryResult(STEP_ROW);
      if (table === "properties")
        return makeQueryResult({
          status: "interested",
          state: "MO",
          address: "123 Main St",
          outreach_dispo: null,
          is_dnc_locked: true,
        });
      if (table === "sequence_enrollments") {
        const builder: Record<string, unknown> = {};
        builder.update = (payload: unknown) => {
          capturedUpdate = payload;
          return builder;
        };
        builder.eq = () => builder;
        builder.in = () => builder;
        builder.then = (resolve: (v: { data: unknown; error: unknown }) => unknown) =>
          resolve({ data: null, error: null });
        return builder;
      }
      throw new Error(`Unexpected table: ${table}`);
    });
    const client = { from } as never;

    const outcome = await processEnrollmentTick(client, BASE_ENROLLMENT);

    expect(outcome).toEqual({
      status: "paused",
      enrollmentId: "enrollment-1",
      reason: "dnc",
    });
    expect(capturedUpdate).toMatchObject({
      status: "opted_out",
      pause_reason: "dnc",
      next_run_at: null,
    });
    expect(sendSmsToContact).not.toHaveBeenCalled();
  });

  it("reports a failed permanent opt-out instead of claiming the lead was paused", async () => {
    const from = vi.fn((table: string) => {
      if (table === "sequence_steps") return makeQueryResult(STEP_ROW);
      if (table === "properties")
        return makeQueryResult({
          status: "interested",
          state: "MO",
          address: "123 Main St",
          outreach_dispo: null,
          is_dnc_locked: true,
        });
      if (table === "sequence_enrollments")
        return makeQueryResult(null, { message: "write rejected" });
      throw new Error(`Unexpected table: ${table}`);
    });

    await expect(
      processEnrollmentTick({ from } as never, BASE_ENROLLMENT),
    ).resolves.toEqual({
      status: "failed",
      enrollmentId: "enrollment-1",
      message: "write rejected",
    });
    expect(sendSmsToContact).not.toHaveBeenCalled();
  });

  it("pauses (resumably) an enrollment when the property was just booked", async () => {
    const client = makeClient({
      status: "lead",
      state: "MO",
      address: "123 Main St",
      outreach_dispo: "booked_appointment",
    });

    const outcome = await processEnrollmentTick(client, BASE_ENROLLMENT);

    expect(outcome).toEqual({
      status: "paused",
      enrollmentId: "enrollment-1",
      reason: "booked_appointment",
    });
  });

  it.each(["nurture", "callback_requested"])(
    "also pauses on the other human-owned dispo %s",
    async (outreach_dispo) => {
      const client = makeClient({
        status: "lead",
        state: "MO",
        address: "123 Main St",
        outreach_dispo,
      });

      const outcome = await processEnrollmentTick(client, BASE_ENROLLMENT);

      expect(outcome).toEqual({
        status: "paused",
        enrollmentId: "enrollment-1",
        reason: outreach_dispo,
      });
    },
  );

  it("still permanently opts out on dnc (regression: SUPPRESSED_DISPOS path unaffected)", async () => {
    let capturedUpdate: unknown;
    const from = vi.fn((table: string) => {
      if (table === "sequence_steps") return makeQueryResult(STEP_ROW);
      if (table === "properties")
        return makeQueryResult({
          status: "lead",
          state: "MO",
          address: "123 Main St",
          outreach_dispo: "dnc",
        });
      if (table === "sequence_enrollments") {
        const builder: Record<string, unknown> = {};
        builder.update = (payload: unknown) => {
          capturedUpdate = payload;
          return builder;
        };
        builder.eq = () => builder;
        builder.in = () => builder;
        builder.then = (resolve: (v: { data: unknown; error: unknown }) => unknown) =>
          resolve({ data: null, error: null });
        return builder;
      }
      throw new Error(`Unexpected table: ${table}`);
    });

    const outcome = await processEnrollmentTick({ from } as never, BASE_ENROLLMENT);

    expect(outcome).toEqual({
      status: "paused",
      enrollmentId: "enrollment-1",
      reason: "dnc",
    });
    expect(capturedUpdate).toMatchObject({
      status: "opted_out",
      pause_reason: "dnc",
      next_run_at: null,
    });
  });

  it("does not pause on a non-suppressing dispo", async () => {
    const client = makeClient({
      status: "lead",
      state: "MO",
      address: "123 Main St",
      outreach_dispo: "not_interested",
    });

    const outcome = await processEnrollmentTick(client, BASE_ENROLLMENT);

    expect(outcome.status).not.toBe("paused");
  });
});

describe("processEnrollmentTick — advancement persistence", () => {
  // In-memory persistence boundary. Claims remain unique across repeated
  // invocations; injected errors leave stored state unchanged, like PostgREST.
  function fixture(opts: {
    action?: "send_sms" | "change_status";
    noCurrentStep?: boolean;
    nextStep?: boolean;
    nextStepError?: boolean;
    runWriteError?: boolean;
    enrollmentWriteError?: boolean;
    consentRetiredCount?: number;
    consentCountError?: boolean;
    consentBoundaryError?: boolean;
    consentBoundary?: string;
  } = {}) {
    const enrollment: Record<string, unknown> = { ...BASE_ENROLLMENT };
    let claimed = false;
    const countQueries: Array<Record<string, unknown>> = [];
    const runUpdates: Array<Record<string, unknown>> = [];
    const from = vi.fn((table: string) => {
      let operation = "select";
      let payload: Record<string, unknown> = {};
      const filters: Record<string, unknown> = {};
      const result = () => {
        const ok = (data: unknown) => ({ data, error: null });
        const fail = (message: string) => ({ data: null, error: { message } });
        if (table === "sequence_steps") {
          if (filters.step_index === 0) {
            return ok(opts.noCurrentStep ? null : {
              ...STEP_ROW,
              action_type: opts.action ?? "send_sms",
              target_status: "contacted",
            });
          }
          if (opts.nextStepError) return fail("next step lookup failed");
          return ok(opts.nextStep ? { delay_after_previous_minutes: 60 } : null);
        }
        if (table === "properties") return ok({
          id: "property-1", status: "new_lead", state: "MO",
          address: "123 Test St", outreach_dispo: null, is_dnc_locked: false,
        });
        if (table === "contacts") return ok({ first_name: "Test" });
        if (table === "sequences") return ok({ append_opt_out: true });
        if (table === "sequence_step_runs") {
          if (operation === "insert") {
            if (claimed) return { data: null, error: { code: "23505", message: "duplicate claim" } };
            claimed = true;
            return ok({ id: "run-1" });
          }
          if (operation === "select" && filters.recovery_action === "consent_unavailable_deferred") {
            countQueries.push({ ...filters });
            if (opts.consentCountError) return { data: null, error: { message: "count failed" }, count: null };
            return { data: null, error: null, count: opts.consentRetiredCount ?? 1 };
          }
          if (operation === "select" && filters.neq_attempt_outcome === "not_attempted") {
            if (opts.consentBoundaryError) return fail("boundary failed");
            return { data: opts.consentBoundary ? [{ created_at: opts.consentBoundary }] : [], error: null };
          }
          if (opts.runWriteError && operation === "update") return fail("run write failed");
          return ok({ id: "run-1" });
        }
        if (table === "sequence_enrollments") {
          if (opts.enrollmentWriteError) return fail("enrollment write failed");
          Object.assign(enrollment, payload);
          return ok({ id: "enrollment-1" });
        }
        throw new Error(`Unexpected table: ${table}`);
      };
      const builder = makeQueryResult(null);
      builder.eq = (key: string, value: unknown) => { filters[key] = value; return builder; };
      builder.neq = (key: string, value: unknown) => { filters[`neq_${key}`] = value; return builder; };
      builder.gt = (key: string, value: unknown) => { filters[`gt_${key}`] = value; return builder; };
      builder.insert = (value: Record<string, unknown>) => { operation = "insert"; payload = value; return builder; };
      builder.update = (value: Record<string, unknown>) => {
        operation = "update";
        payload = value;
        if (table === "sequence_step_runs") runUpdates.push(value);
        return builder;
      };
      builder.maybeSingle = builder.single = () => Promise.resolve(result());
      builder.then = (resolve: (value: ReturnType<typeof result>) => unknown) => resolve(result());
      return builder;
    });
    return {
      client: {
        from,
        rpc: vi.fn().mockResolvedValue({ data: [{ outcome: "active" }], error: null }),
      } as never,
      enrollment,
      from,
      countQueries,
      runUpdates,
    };
  }

  beforeEach(() => {
    vi.mocked(sendSmsToContact).mockResolvedValue({ status: "sent", messageId: "msg-1", externalId: "provider-1" });
  });

  it.each(["send_sms", "change_status"] as const)(
    "%s: a failed next-step lookup must not complete the enrollment",
    async (action) => {
      const { client, enrollment } = fixture({ action, nextStepError: true });
      expect(await processEnrollmentTick(client, BASE_ENROLLMENT)).toMatchObject({
        status: "failed", message: expect.stringContaining("next step lookup failed"),
      });
      expect(enrollment.status).toBe("paused");
      expect(enrollment.pause_reason).toBe("reconciliation_required");
      expect(enrollment.completed_at).toBeUndefined();
      expect(await processEnrollmentTick(client, BASE_ENROLLMENT)).toMatchObject({ status: "skipped_already_claimed" });
      expect(sendSmsToContact).toHaveBeenCalledTimes(action === "send_sms" ? 1 : 0);
    },
  );

  it.each(["send_sms", "change_status"] as const)(
    "%s: a failed run write must not advance the enrollment",
    async (action) => {
      const { client, enrollment } = fixture({ action, runWriteError: true, nextStep: true });
      expect(await processEnrollmentTick(client, BASE_ENROLLMENT)).toMatchObject({
        status: "failed", message: expect.stringContaining("run write failed"),
      });
      expect(enrollment.current_step_index).toBe(0);
      expect(await processEnrollmentTick(client, BASE_ENROLLMENT)).toMatchObject({ status: "skipped_already_claimed" });
      expect(sendSmsToContact).toHaveBeenCalledTimes(action === "send_sms" ? 1 : 0);
    },
  );

  it.each([true, false])("reports an enrollment write failure with nextStep=%s", async (nextStep) => {
    const { client, enrollment } = fixture({ enrollmentWriteError: true, nextStep });
    expect(await processEnrollmentTick(client, BASE_ENROLLMENT)).toMatchObject({
      status: "failed", message: expect.stringContaining("enrollment write failed"),
    });
    expect(enrollment.status).toBe("active");
    expect(enrollment.current_step_index).toBe(0);
  });

  it("reports a failed completion write when the current step is absent", async () => {
    const { client } = fixture({ noCurrentStep: true, enrollmentWriteError: true });
    expect(await processEnrollmentTick(client, BASE_ENROLLMENT)).toMatchObject({
      status: "failed", message: expect.stringContaining("enrollment write failed"),
    });
    expect(sendSmsToContact).not.toHaveBeenCalled();
  });

  it.each(["sent", "queued"] as const)("advances an accepted %s message once and retains its duplicate guard", async (status) => {
    vi.mocked(sendSmsToContact).mockResolvedValue(status === "sent"
      ? { status, messageId: "msg-1", externalId: "provider-1" }
      : { status, messageId: "msg-1" });
    const { client, enrollment } = fixture({ nextStep: true });
    expect(await processEnrollmentTick(client, BASE_ENROLLMENT)).toMatchObject({ status: "sent", messageId: "msg-1" });
    expect(enrollment.current_step_index).toBe(1);
    expect(enrollment.next_run_at).toEqual(expect.any(String));
    expect(await processEnrollmentTick(client, BASE_ENROLLMENT)).toMatchObject({ status: "skipped_already_claimed" });
    expect(sendSmsToContact).toHaveBeenCalledTimes(1);
  });

  it("pauses for reconciliation when provider acceptance is known but receipt persistence fails", async () => {
    vi.mocked(sendSmsToContact).mockResolvedValue({
      status: "db_error",
      messageId: "msg-1",
      externalId: "provider-accepted",
      deliveryOutcome: "accepted",
      error: "message write failed",
    });
    const { client, enrollment } = fixture({ nextStep: true });

    const outcome = await processEnrollmentTick(client, BASE_ENROLLMENT);

    expect(outcome).toMatchObject({
      status: "failed",
      message: "message write failed",
    });
    expect(enrollment).toMatchObject({
      status: "paused",
      pause_reason: "reconciliation_required",
      current_step_index: 0,
    });
  });

  it("retires a quiet-hours claim with audit state before rescheduling", async () => {
    vi.mocked(sendSmsToContact).mockResolvedValue({
      status: "blocked_quiet_hours",
      reason: "quiet hours",
      check: { ok: false, reason: "outside_window", localTime: "22:00", zone: "America/Chicago" },
    });
    const { client, enrollment } = fixture();

    const outcome = await processEnrollmentTick(client, BASE_ENROLLMENT);

    expect(outcome).toMatchObject({
      status: "rescheduled_quiet_hours",
      enrollmentId: "enrollment-1",
    });
    expect(enrollment.next_run_at).toEqual(expect.any(String));
  });

  it("a transient stop-texting/hostile hold read failure retries instead of pausing", async () => {
    // send.ts reads the hold before sequence authorization, so the claim is still
    // not_attempted when this outcome comes back.
    vi.mocked(sendSmsToContact).mockResolvedValue({
      status: "blocked_fresh_state_unavailable",
      messageId: "msg-h",
      error: "hold state reload: read timeout",
    });
    const { client, enrollment } = fixture();

    const outcome = await processEnrollmentTick(client, BASE_ENROLLMENT);

    expect(outcome).toMatchObject({ status: "rescheduled_consent_unavailable", enrollmentId: "enrollment-1" });
    expect(enrollment.status).toBe("active");
    expect(enrollment.pause_reason ?? null).toBeNull();
    expect(enrollment.next_run_at).toEqual(expect.any(String));
  });

  it("does not pause as provider_failed: records not_attempted/consent_unavailable and reschedules for retry", async () => {
    vi.mocked(sendSmsToContact).mockResolvedValue({
      status: "blocked_fresh_state_unavailable",
      error: "consent read failed",
    });
    const { client, enrollment } = fixture();

    const outcome = await processEnrollmentTick(client, BASE_ENROLLMENT);

    expect(outcome).toMatchObject({
      status: "rescheduled_consent_unavailable",
      reason: "consent_unavailable",
      enrollmentId: "enrollment-1",
    });
    expect(enrollment.status).toBe("active");
    expect(enrollment.pause_reason ?? null).toBeNull();
    expect(enrollment.current_step_index).toBe(0);
    expect(enrollment.next_run_at).toEqual(expect.any(String));
  });

  it.each([
    [11, "rescheduled_consent_unavailable"],
    [12, "paused"],
  ] as const)("consent_unavailable retirement #%i -> %s", async (count, status) => {
    vi.mocked(sendSmsToContact).mockResolvedValue({
      status: "blocked_fresh_state_unavailable",
      error: "consent read failed",
    });
    const { client, enrollment } = fixture({ consentRetiredCount: count });

    const outcome = await processEnrollmentTick(client, BASE_ENROLLMENT);

    expect(outcome).toMatchObject({ status, enrollmentId: "enrollment-1" });
    if (status === "paused") {
      expect(outcome).toMatchObject({ reason: "consent_unavailable" });
      expect(enrollment).toMatchObject({ status: "paused", pause_reason: "consent_unavailable" });
      expect(reportError).toHaveBeenCalledTimes(1);
    } else {
      expect(enrollment.status).toBe("active");
      expect(reportError).not.toHaveBeenCalled();
    }
  });

  it("counts only deferred rows after the last non-not_attempted run (earlier outage / provider attempt resets)", async () => {
    vi.mocked(sendSmsToContact).mockResolvedValue({ status: "blocked_fresh_state_unavailable", error: "x" });
    const { client, countQueries } = fixture({ consentRetiredCount: 3, consentBoundary: "2026-10-01T00:00:00Z" });
    await processEnrollmentTick(client, BASE_ENROLLMENT);
    expect(countQueries[0]).toMatchObject({
      recovery_action: "consent_unavailable_deferred",
      gt_created_at: "2026-10-01T00:00:00Z",
    });
    // Quiet-hours retirements are not_attempted rows: they are neither counted
    // (recovery_action differs) nor a boundary (excluded by the not_attempted filter).
    expect(countQueries[0]).not.toHaveProperty("neq_attempt_outcome");
  });

  it.each([
    ["count query errors", { consentCountError: true }],
    ["boundary query errors", { consentBoundaryError: true }],
  ] as const)("fails closed when the %s: pauses as consent_unavailable and reports", async (_label, opts) => {
    vi.mocked(sendSmsToContact).mockResolvedValue({ status: "blocked_fresh_state_unavailable", error: "x" });
    const { client, enrollment } = fixture(opts);
    const outcome = await processEnrollmentTick(client, BASE_ENROLLMENT);
    expect(outcome).toMatchObject({ status: "paused", reason: "consent_unavailable" });
    expect(enrollment).toMatchObject({ status: "paused", pause_reason: "consent_unavailable" });
    expect(reportError).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["established", { senderSource: "established" as const }, "established_sender_unavailable"],
    ["default", {}, "no approved sender for first-touch sequence send"],
  ])("a blocked %s sender skips the run and pauses with its own reason", async (_label, extra, reason) => {
    vi.mocked(sendSmsToContact).mockResolvedValue({ status: "blocked_no_approved_sender", reason: "blocked", ...extra });
    const { client, enrollment, runUpdates } = fixture({ nextStep: true });

    expect(await processEnrollmentTick(client, BASE_ENROLLMENT)).toEqual({
      status: "paused", enrollmentId: "enrollment-1", reason,
    });
    expect(enrollment).toMatchObject({ status: "paused", pause_reason: reason, current_step_index: 0 });
    expect(runUpdates).toEqual([
      expect.objectContaining({ skipped_reason: "provider_failed", attempt_outcome: "not_attempted" }),
    ]);
  });

  it("leaves the sender to the transport, so a seller with local history is texted from that number", async () => {
    // Which number wins is proven in send.test.ts (U2, U8, U10); the drip must keep asking for that resolution.
    const { client } = fixture({ nextStep: true });
    expect(await processEnrollmentTick(client, BASE_ENROLLMENT)).toMatchObject({ status: "sent" });
    const input = vi.mocked(sendSmsToContact).mock.calls[0]![1];
    expect(input).toMatchObject({ requireStickyFrom: true, allowDefaultFromWhenNoSticky: true });
    expect(input).not.toHaveProperty("from");
    expect(input).not.toHaveProperty("campaignId");
  });

  it("an established-sender lookup failure keeps its prefix on the run and pauses provider_failed", async () => {
    const error = "established sender lookup failed: read timeout";
    vi.mocked(sendSmsToContact).mockResolvedValue({ status: "db_error", error });
    const { client, enrollment, runUpdates } = fixture({ nextStep: true });

    await processEnrollmentTick(client, BASE_ENROLLMENT);

    expect(runUpdates).toEqual([
      expect.objectContaining({ skipped_reason: "provider_failed", failure_reason: error, attempt_outcome: "not_attempted" }),
    ]);
    expect(enrollment).toMatchObject({ status: "paused", pause_reason: "provider_failed" });
  });

  it("completes after the final successful step", async () => {
    const { client, enrollment } = fixture();
    expect(await processEnrollmentTick(client, BASE_ENROLLMENT)).toMatchObject({ status: "sent" });
    expect(enrollment).toMatchObject({ status: "completed", next_run_at: null });
  });

  it("persists no_phone when an enrollment has no contact", async () => {
    const { client, enrollment } = fixture();
    const outcome = await processEnrollmentTick(client, { ...BASE_ENROLLMENT, contact_id: null });
    expect(outcome).toMatchObject({ status: "paused", reason: "no_phone" });
    expect(enrollment).toMatchObject({ status: "paused", pause_reason: "no_phone" });
    expect(sendSmsToContact).not.toHaveBeenCalled();
  });

  it.each(["blocked_no_phone", "contact_not_found"] as const)(
    "persists no_phone after %s",
    async (status) => {
      vi.mocked(sendSmsToContact).mockResolvedValue({ status } as Awaited<ReturnType<typeof sendSmsToContact>>);
      const { client, enrollment } = fixture();
      const outcome = await processEnrollmentTick(client, BASE_ENROLLMENT);
      expect(outcome).toMatchObject({ status: "paused", reason: "no_phone" });
      expect(enrollment).toMatchObject({ status: "paused", pause_reason: "no_phone" });
    },
  );
});

describe("processEnrollmentTick — send_sms race: booking lands after the early gate", () => {
  it("pauses (resumably) without advancing when send.ts's fresh check catches a booking that landed after the early gate passed", async () => {
    // The early gate (step 2) sees a clean dispo and lets the tick proceed
    // into send_sms. The flip to booked_appointment is simulated as having
    // happened inside send.ts's own immediately-before-provider-call
    // re-check — represented here by mocking sendSmsToContact to return
    // exactly what that fresh check now returns instead of "sent".
    const cleanPropertyRow = {
      status: "lead",
      state: "MO",
      address: "123 Main St",
      city: "Kansas City",
      zip: "64111",
      market: "KC",
      org_id: null,
      outreach_dispo: null,
    };
    const from = vi.fn((table: string) => {
      if (table === "sequence_steps") return makeQueryResult(STEP_ROW);
      if (table === "properties") return makeQueryResult(cleanPropertyRow);
      if (table === "contacts") return makeQueryResult({ first_name: "Sam", last_name: "Test" });
      if (table === "sequences") return makeQueryResult({ append_opt_out: true });
      if (table === "sequence_step_runs") {
        const builder: Record<string, unknown> = {};
        builder.insert = () => builder;
        builder.update = () => builder;
        builder.select = () => builder;
        builder.eq = () => builder;
        builder.in = () => builder;
        builder.single = () => Promise.resolve({ data: { id: "run-1" }, error: null });
        builder.maybeSingle = () => Promise.resolve({ data: { id: "run-1" }, error: null });
        builder.then = (resolve: (v: { data: unknown; error: unknown }) => unknown) =>
          resolve({ data: null, error: null });
        return builder;
      }
      if (table === "sequence_enrollments") return makeQueryResult(null);
      throw new Error(`Unexpected table in test: ${table}`);
    });
    const client = { from } as never;

    vi.mocked(sendSmsToContact).mockResolvedValue({
      status: "blocked_automated_suppressed",
      messageId: "msg-race-1",
      reason:
        "Property has a human-owned disposition: booked_appointment. Automated sends are suppressed.",
      source: "human_owned_dispo",
      outreachDispo: "booked_appointment",
      consentState: null,
    });

    const outcome = await processEnrollmentTick(client, BASE_ENROLLMENT);

    expect(outcome).toEqual({
      status: "paused",
      enrollmentId: "enrollment-1",
      reason: "terminal_dispo",
    });
    expect(vi.mocked(sendSmsToContact)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(sendSmsToContact)).toHaveBeenCalledWith(
      client,
      expect.objectContaining({ origin: "automated" }),
    );
  });
});

describe("processEnrollmentTick — change_status DNC race", () => {
  it("does not report a status change when a concurrent DNC lock wins", async () => {
    let propertyCall = 0;
    let enrollmentUpdate: unknown;
    const changeStep = {
      ...STEP_ROW,
      action_type: "change_status",
      target_status: "contacted",
    };
    const from = vi.fn((table: string) => {
      if (table === "sequence_steps") return makeQueryResult(changeStep);
      if (table === "properties") {
        propertyCall += 1;
        if (propertyCall === 1) {
          return makeQueryResult({
            status: "new_lead",
            state: "MO",
            address: "123 Main St",
            outreach_dispo: null,
            is_dnc_locked: false,
          });
        }
        if (propertyCall === 2) return makeQueryResult(null);
        return makeQueryResult({ is_dnc_locked: true });
      }
      // Legacy drip (routing_v2_key null): the routing v2 gate passes straight through.
      if (table === "sequences") return makeQueryResult({ routing_v2_key: null });
      if (table === "sequence_step_runs") {
        return makeQueryResult({ id: "run-1" });
      }
      if (table === "sequence_enrollments") {
        const builder = makeQueryResult(null) as Record<string, unknown>;
        builder.update = (payload: unknown) => {
          enrollmentUpdate = payload;
          return builder;
        };
        return builder;
      }
      throw new Error(`Unexpected table: ${table}`);
    });

    const outcome = await processEnrollmentTick(
      { from } as never,
      BASE_ENROLLMENT,
    );

    expect(outcome).toEqual({
      status: "paused",
      enrollmentId: "enrollment-1",
      reason: "dnc",
    });
    expect(enrollmentUpdate).toMatchObject({
      status: "opted_out",
      pause_reason: "dnc",
    });
  });

  it("reports failure when stopping the enrollment after the race fails", async () => {
    let propertyCall = 0;
    const changeStep = {
      ...STEP_ROW,
      action_type: "change_status",
      target_status: "contacted",
    };
    const from = vi.fn((table: string) => {
      if (table === "sequence_steps") return makeQueryResult(changeStep);
      if (table === "properties") {
        propertyCall += 1;
        if (propertyCall === 1) {
          return makeQueryResult({
            status: "new_lead",
            state: "MO",
            address: "123 Main St",
            outreach_dispo: null,
            is_dnc_locked: false,
          });
        }
        if (propertyCall === 2) return makeQueryResult(null);
        return makeQueryResult({ is_dnc_locked: true });
      }
      // Legacy drip (routing_v2_key null): the routing v2 gate passes straight through.
      if (table === "sequences") return makeQueryResult({ routing_v2_key: null });
      if (table === "sequence_step_runs") {
        return makeQueryResult({ id: "run-1" });
      }
      if (table === "sequence_enrollments") {
        return makeQueryResult(null, { message: "enrollment write failed" });
      }
      throw new Error(`Unexpected table: ${table}`);
    });

    await expect(
      processEnrollmentTick({ from } as never, BASE_ENROLLMENT),
    ).resolves.toEqual({
      status: "failed",
      enrollmentId: "enrollment-1",
      message: "enrollment write failed",
    });
  });
});
