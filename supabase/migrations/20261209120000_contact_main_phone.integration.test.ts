import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

import { Client } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { requireLoopbackPostgresUrl } from "@/lib/testing/loopback-postgres-url";

/**
 * "Make main number" (migration 20261209120000). Local-only, real Postgres. The rollback runs first, then the
 * migration is applied, so both files are exercised. Every test runs in one rolled-back transaction with its
 * own org. Phone numbers are obviously fake (+1816555xxxx).
 */
const url = requireLoopbackPostgresUrl(process.env.TEST_SUPABASE_DB_URL ?? "");
const read = (rel: string) => readFileSync(path.join(__dirname, rel), "utf8");
const MIGRATION = read("20261209120000_contact_main_phone.sql");
const ROLLBACK = read("../rollbacks/20261209120000_contact_main_phone.sql");

const A = "+18165550101";
const B = "+18165550102";
const C = "+18165550103";
const D = "+18165550104";

let db: Client;
let org = "";
let actor = "";
let outsider = "";

type Phones = [string | null, string | null, string | null];
type Types = [string, string, string];

async function setRole(role: "authenticated" | "service_role") {
  await db.query(`set local role ${role}`);
  await db.query("select set_config('request.jwt.claim.role',$1,true)", [role]);
  await db.query("select set_config('request.jwt.claim.sub',$1,true)", [actor]);
}

async function newContact(phones: Phones, types?: Types, extra: { dnc?: boolean; orgId?: string } = {}) {
  const id = randomUUID();
  const t: Types = types ?? ["mobile", "mobile", "mobile"];
  await db.query("set local sandra.allow_unverified_lead_phone = 'on'");
  await db.query(
    `insert into public.contacts(id,org_id,first_name,phone_1,phone_2,phone_3,phone_1_type,phone_2_type,phone_3_type,do_not_contact)
     values ($1,$2,'Test',$3,$4,$5,$6,$7,$8,$9)`,
    [id, extra.orgId ?? org, phones[0], phones[1], phones[2], t[0], t[1], t[2], extra.dnc ?? false],
  );
  await db.query("set local sandra.allow_unverified_lead_phone = ''");
  return id;
}

async function newProperty(contactId: string | null, extra: { training?: boolean; orgId?: string } = {}) {
  const id = randomUUID();
  if (extra.training) await setRole("service_role");
  await db.query(
    `insert into public.properties(id,org_id,address,city,state,homeowner_contact_id,status,is_training)
     values ($1,$2,'1 Test Way','Kansas City','MO',$3,'new_lead',$4)`,
    [id, extra.orgId ?? org, contactId, extra.training ?? false],
  );
  if (extra.training) await db.query("reset role");
  return id;
}

async function contactRow(id: string) {
  return (
    await db.query(
      `select phone_1, phone_1_type, phone_2, phone_2_type, phone_3, phone_3_type,
              main_phone_e164, main_phone_set_at, main_phone_set_by, do_not_contact
         from public.contacts where id = $1`,
      [id],
    )
  ).rows[0];
}

async function callFn(property: string, e164: string, replaceE164: string | null = null, who = actor, orgId = org) {
  await setRole("service_role");
  try {
    const r = await db.query("select public.fn_set_contact_main_phone($1,$2,$3,$4,$5) as v", [
      orgId,
      property,
      e164,
      replaceE164,
      who,
    ]);
    return r.rows[0].v as { changed: boolean; from_slot: number | null; added: boolean; replaced_slot: number | null };
  } finally {
    // After a refusal the transaction is aborted; expectCode rolls back to its savepoint and resets the role.
    await db.query("reset role").catch(() => {});
  }
}

async function expectCode(run: () => Promise<unknown>, code: string) {
  await db.query("savepoint expected_error");
  let caught: unknown;
  try {
    await run();
  } catch (error) {
    caught = error;
  }
  await db.query("rollback to savepoint expected_error");
  await db.query("release savepoint expected_error");
  await db.query("reset role");
  expect(caught, `expected ${code}`).toMatchObject({ message: expect.stringContaining(`${code}:`) });
}

beforeAll(async () => {
  db = new Client({ connectionString: url });
  await db.connect();
  await db.query(ROLLBACK);
  await db.query(MIGRATION);
});

afterAll(async () => {
  await db.end();
});

beforeEach(async () => {
  await db.query("begin");
  org = randomUUID();
  actor = randomUUID();
  outsider = randomUUID();
  await db.query("insert into auth.users(id) values ($1),($2)", [actor, outsider]);
  await db.query("insert into public.organizations(id,name) values ($1,$2)", [org, `main-phone ${org}`]);
  await db.query("insert into public.memberships(user_id,org_id,role) values ($1,$2,'owner')", [actor, org]);
});

afterEach(async () => {
  await db.query("rollback");
  await db.query("reset role").catch(() => {});
});

describe("fn_set_contact_main_phone: success paths", () => {
  it("makes a saved number main: it moves to slot 1, types travel, the marker is set", async () => {
    const c = await newContact([A, B, C], ["landline", "mobile", "mobile"]);
    const p = await newProperty(c);
    const out = await callFn(p, B);
    expect(out).toEqual({ changed: true, from_slot: 2, added: false, replaced_slot: null });
    const row = await contactRow(c);
    expect([row.phone_1, row.phone_2, row.phone_3]).toEqual([B, A, C]);
    expect([row.phone_1_type, row.phone_2_type, row.phone_3_type]).toEqual(["mobile", "landline", "mobile"]);
    expect(row.main_phone_e164).toBe(B);
    expect(row.main_phone_set_by).toBe(actor);
    expect(row.main_phone_set_at).not.toBeNull();
  });

  it("keeps a known landline type when a landline is chosen", async () => {
    const c = await newContact([A, B, null], ["mobile", "landline", "unknown"]);
    const p = await newProperty(c);
    await callFn(p, B);
    const row = await contactRow(c);
    expect([row.phone_1, row.phone_1_type, row.phone_2, row.phone_2_type]).toEqual([B, "landline", A, "mobile"]);
  });

  it("an unknown-typed chosen number becomes mobile", async () => {
    const c = await newContact([A, B, null], ["mobile", "unknown", "unknown"]);
    const p = await newProperty(c);
    await callFn(p, B);
    const row = await contactRow(c);
    expect([row.phone_1, row.phone_1_type]).toEqual([B, "mobile"]);
  });

  it("an unknown-typed old primary shifts to slot 2 still unknown (the unverified-phone bypass), and the session setting is restored", async () => {
    const c = await newContact([A, B, null], ["unknown", "mobile", "unknown"]);
    const p = await newProperty(c);
    await db.query("set local sandra.allow_unverified_lead_phone = 'previous'");
    await callFn(p, B);
    const row = await contactRow(c);
    expect([row.phone_1, row.phone_1_type, row.phone_2, row.phone_2_type]).toEqual([B, "mobile", A, "unknown"]);
    const flag = (await db.query("select current_setting('sandra.allow_unverified_lead_phone', true) as v")).rows[0].v;
    expect(flag).toBe("previous");
    // Without the call's bypass the trigger really does refuse this write: the test above is not vacuous.
    await db.query("savepoint no_bypass");
    await db.query("set local sandra.allow_unverified_lead_phone = ''");
    await expect(
      db.query("update public.contacts set phone_3 = $2, phone_3_type = 'unknown' where id = $1", [c, C]),
    ).rejects.toMatchObject({ message: expect.stringContaining("phone_3 requires a line type") });
    await db.query("rollback to savepoint no_bypass");
  });

  it("the number already in slot 1 can be made main without reordering", async () => {
    const c = await newContact([A, B, null]);
    const p = await newProperty(c);
    const out = await callFn(p, A);
    expect(out).toEqual({ changed: true, from_slot: 1, added: false, replaced_slot: null });
    const row = await contactRow(c);
    expect([row.phone_1, row.phone_2]).toEqual([A, B]);
    expect(row.main_phone_e164).toBe(A);
  });

  it("is idempotent: the same call again changes nothing", async () => {
    const c = await newContact([A, B, null]);
    const p = await newProperty(c);
    await callFn(p, B);
    const first = await contactRow(c);
    const again = await callFn(p, B);
    expect(again).toEqual({ changed: false, from_slot: 1, added: false, replaced_slot: null });
    const second = await contactRow(c);
    expect(second).toEqual(first);
  });

  it("matches a number saved in a different format", async () => {
    const c = await newContact(["(816) 555-0101", "816-555-0102", null]);
    const p = await newProperty(c);
    const out = await callFn(p, B);
    expect(out.added).toBe(false);
    const row = await contactRow(c);
    // The chosen number is written as normalized E.164; the other slots keep their saved text.
    expect([row.phone_1, row.phone_2]).toEqual([B, "(816) 555-0101"]);
    expect(row.main_phone_e164).toBe(B);
  });

  it("adds a new number into a free slot as the main number, typed mobile, others after it in order", async () => {
    const c = await newContact([A, B, null], ["landline", "mobile", "unknown"]);
    const p = await newProperty(c);
    const out = await callFn(p, C);
    expect(out).toEqual({ changed: true, from_slot: null, added: true, replaced_slot: null });
    const row = await contactRow(c);
    expect([row.phone_1, row.phone_2, row.phone_3]).toEqual([C, A, B]);
    expect([row.phone_1_type, row.phone_2_type, row.phone_3_type]).toEqual(["mobile", "landline", "mobile"]);
    expect(row.main_phone_e164).toBe(C);
  });

  it("adds a number to a contact with no phones", async () => {
    const c = await newContact([null, null, null], ["unknown", "unknown", "unknown"]);
    const p = await newProperty(c);
    await callFn(p, A);
    const row = await contactRow(c);
    expect([row.phone_1, row.phone_1_type, row.phone_2, row.phone_3]).toEqual([A, "mobile", null, null]);
  });

  it("when all three are full and a number to replace is named, that number is replaced and nothing else is lost", async () => {
    const c = await newContact([A, B, C], ["landline", "mobile", "mobile"]);
    const p = await newProperty(c);
    const out = await callFn(p, D, B);
    expect(out).toEqual({ changed: true, from_slot: null, added: true, replaced_slot: 2 });
    const row = await contactRow(c);
    expect([row.phone_1, row.phone_2, row.phone_3]).toEqual([D, A, C]);
    expect([row.phone_1_type, row.phone_2_type, row.phone_3_type]).toEqual(["mobile", "landline", "mobile"]);
  });

  it("a number to replace sent when a slot is free, or for a number that is already saved, drops nothing", async () => {
    const c = await newContact([A, B, null]);
    const p = await newProperty(c);
    const out = await callFn(p, C, A);
    expect(out.replaced_slot).toBeNull();
    expect((await contactRow(c)).phone_3).toBe(B);
    const c2 = await newContact([B, C, D]);
    const p2 = await newProperty(c2);
    const out2 = await callFn(p2, D, B);
    expect(out2.replaced_slot).toBeNull();
    const row = await contactRow(c2);
    expect([row.phone_1, row.phone_2, row.phone_3]).toEqual([D, B, C]);
  });

  it("a sent message to the replaced number does not block the replacement", async () => {
    const c = await newContact([A, B, C]);
    const p = await newProperty(c);
    await db.query(
      `insert into public.messages(org_id,contact_id,channel,direction,provider,from_address,to_address,body,status)
       values ($1,$4,'sms','outbound','sendillo',$2,$3,'x','sent')`,
      [org, "+18165550999", C, c],
    );
    await expect(callFn(p, D, C)).resolves.toMatchObject({ replaced_slot: 3 });
  });
});

describe("fn_set_contact_main_phone: refusals (each has its own code and writes nothing)", () => {
  it("MAIN_PHONE_SLOTS_FULL: three saved, a new number, nothing named to replace", async () => {
    const c = await newContact([A, B, C]);
    const p = await newProperty(c);
    const before = await contactRow(c);
    await expectCode(() => callFn(p, D), "MAIN_PHONE_SLOTS_FULL");
    expect(await contactRow(c)).toEqual(before);
  });

  it("MAIN_PHONE_QUEUED_MESSAGES: the number to replace still has queued, pending or paused texts", async () => {
    for (const [n, status] of ["queued", "pending", "paused"].entries()) {
      const one = `+181655503${n}1`;
      const two = `+181655503${n}2`;
      const three = `+181655503${n}3`;
      const c = await newContact([one, two, three]);
      const p = await newProperty(c);
      await db.query(
        `insert into public.messages(org_id,contact_id,channel,direction,provider,from_address,to_address,body,status)
         values ($1,$5,'sms','outbound','sendillo',$2,$3,'x',$4)`,
        [org, "+18165550999", two, status, c],
      );
      const before = await contactRow(c);
      await expectCode(() => callFn(p, D, two), "MAIN_PHONE_QUEUED_MESSAGES");
      expect(await contactRow(c)).toEqual(before);
      await db.query("delete from public.messages where org_id = $1", [org]);
    }
  });

  it("another contact's queued text to the same number does not block the replacement", async () => {
    const c = await newContact([A, B, C]);
    const p = await newProperty(c);
    const other = await newContact(["+18165550888", null, null]);
    await db.query(
      `insert into public.messages(org_id,contact_id,channel,direction,provider,from_address,to_address,body,status)
       values ($1,$2,'sms','outbound','sendillo','+18165550999',$3,'x','queued')`,
      [org, other, B],
    );
    await expect(callFn(p, D, B)).resolves.toMatchObject({ replaced_slot: 2 });
  });

  it("MAIN_PHONE_NUMBER_DNC: a registry number is never written and the lead is not locked", async () => {
    const c = await newContact([A, B, null]);
    const p = await newProperty(c);
    await db.query(
      `insert into public.global_phone_dnc_registry(org_id,phone_e164,first_consumer_id,first_source_event_id,first_evidence_sha256)
       values ($1,$2,$3,'evt-1',$4)`,
      [org, C, randomUUID(), "a".repeat(64)],
    );
    const before = await contactRow(c);
    await expectCode(() => callFn(p, C), "MAIN_PHONE_NUMBER_DNC");
    const after = await contactRow(c);
    expect(after).toEqual(before);
    expect(after.do_not_contact).toBe(false);
    const locked = (await db.query("select is_dnc_locked from public.properties where id = $1", [p])).rows[0].is_dnc_locked;
    expect(locked).toBe(false);
  });

  it("a registry number already saved on the contact is refused too", async () => {
    const c = await newContact([A, B, null]);
    const p = await newProperty(c);
    await db.query(
      `insert into public.global_phone_dnc_registry(org_id,phone_e164,first_consumer_id,first_source_event_id,first_evidence_sha256)
       values ($1,$2,$3,'evt-2',$4)`,
      [org, B, randomUUID(), "b".repeat(64)],
    );
    await expectCode(() => callFn(p, B), "MAIN_PHONE_NUMBER_DNC");
  });

  it("MAIN_PHONE_NUMBER_IN_USE: another contact in the org already has it as phone_1", async () => {
    await newContact([C, null, null]);
    const c = await newContact([A, B, null]);
    const p = await newProperty(c);
    const before = await contactRow(c);
    await expectCode(() => callFn(p, C), "MAIN_PHONE_NUMBER_IN_USE");
    expect(await contactRow(c)).toEqual(before);
  });

  it("the same number as another org's phone_1 is fine", async () => {
    const otherOrg = randomUUID();
    await db.query("insert into public.organizations(id,name) values ($1,'other')", [otherOrg]);
    await newContact([C, null, null], undefined, { orgId: otherOrg });
    const c = await newContact([A, null, null]);
    const p = await newProperty(c);
    await expect(callFn(p, C)).resolves.toMatchObject({ changed: true });
  });

  it("MAIN_PHONE_NO_HOMEOWNER: no contact, another org's property, or a deleted lead", async () => {
    const orphan = await newProperty(null);
    await expectCode(() => callFn(orphan, A), "MAIN_PHONE_NO_HOMEOWNER");
    const c = await newContact([A, null, null]);
    const p = await newProperty(c);
    const otherOrg = randomUUID();
    await db.query("insert into public.organizations(id,name) values ($1,'other')", [otherOrg]);
    await db.query("insert into public.memberships(user_id,org_id,role) values ($1,$2,'owner')", [actor, otherOrg]);
    await expectCode(() => callFn(p, B, null, actor, otherOrg), "MAIN_PHONE_NO_HOMEOWNER");
    await db.query("update public.properties set deleted_at = now() where id = $1", [p]);
    await expectCode(() => callFn(p, B), "MAIN_PHONE_NO_HOMEOWNER");
  });

  it("MAIN_PHONE_TRAINING: a practice lead is read-only", async () => {
    const c = await newContact([A, B, null]);
    const p = await newProperty(c, { training: true });
    await expectCode(() => callFn(p, B), "MAIN_PHONE_TRAINING");
  });

  it("MAIN_PHONE_DNC_LOCKED: a locked property, or a do-not-contact contact", async () => {
    const c = await newContact([A, B, null]);
    const p = await newProperty(c);
    await db.query("update public.properties set is_dnc_locked = true where id = $1", [p]);
    await expectCode(() => callFn(p, B), "MAIN_PHONE_DNC_LOCKED");
    const c2 = await newContact([C, D, null], undefined, { dnc: true });
    const p2 = await newProperty(c2);
    await expectCode(() => callFn(p2, D), "MAIN_PHONE_DNC_LOCKED");
  });

  it("MAIN_PHONE_INVALID_NUMBER", async () => {
    const c = await newContact([A, B, C]);
    const p = await newProperty(c);
    for (const bad of ["not a number", "+441234567890", "+18165550", ""]) {
      await expectCode(() => callFn(p, bad), "MAIN_PHONE_INVALID_NUMBER");
    }
  });

  it("MAIN_PHONE_REPLACE_STALE: the number to replace is not (or no longer) one of the saved numbers", async () => {
    const c = await newContact([A, B, C]);
    const p = await newProperty(c);
    const before = await contactRow(c);
    for (const stale of ["+18165550777", "garbage"]) {
      await expectCode(() => callFn(p, D, stale), "MAIN_PHONE_REPLACE_STALE");
    }
    expect(await contactRow(c)).toEqual(before);
    // a different spelling of a saved number still matches
    await expect(callFn(p, D, "(816) 555-0102")).resolves.toMatchObject({ replaced_slot: 2 });
  });

  it("MAIN_PHONE_NOT_MEMBER: an actor outside the org is refused", async () => {
    const c = await newContact([A, B, null]);
    const p = await newProperty(c);
    await expectCode(() => callFn(p, B, null, outsider), "MAIN_PHONE_NOT_MEMBER");
    expect((await contactRow(c)).main_phone_e164).toBeNull();
  });

  it("only service_role may execute the function", async () => {
    const c = await newContact([A, B, null]);
    const p = await newProperty(c);
    await db.query("savepoint no_exec");
    await db.query("set local role authenticated");
    await expect(
      db.query("select public.fn_set_contact_main_phone($1,$2,$3,null,$4)", [org, p, B, actor]),
    ).rejects.toMatchObject({ code: "42501" });
    await db.query("rollback to savepoint no_exec");
    await db.query("reset role");
    expect((await contactRow(c)).main_phone_e164).toBeNull();
  });
});

describe("marker invariant (trigger contacts_main_phone_marker_guard)", () => {
  async function marked() {
    const c = await newContact([A, B, C]);
    const p = await newProperty(c);
    await callFn(p, B);
    return { c, p };
  }

  it("a writer that changes phone_1 to another number clears the marker (skip trace / CSV / hand edit)", async () => {
    const { c } = await marked();
    await db.query("update public.contacts set phone_1 = $2, phone_1_type = 'mobile' where id = $1", [c, C]);
    const row = await contactRow(c);
    expect(row.main_phone_e164).toBeNull();
    expect(row.main_phone_set_at).toBeNull();
    expect(row.main_phone_set_by).toBeNull();
  });

  it("removing phone_1 clears the marker, and putting the number back does not bring it back", async () => {
    const { c } = await marked();
    await db.query("update public.contacts set phone_1 = null where id = $1", [c]);
    expect((await contactRow(c)).main_phone_e164).toBeNull();
    await db.query("update public.contacts set phone_1 = $2, phone_1_type = 'mobile' where id = $1", [c, B]);
    expect((await contactRow(c)).main_phone_e164).toBeNull();
  });

  it("changing phone_2 or phone_3, or rewriting phone_1 in another format, keeps the marker", async () => {
    const { c } = await marked();
    await db.query("update public.contacts set phone_2 = $2 where id = $1", [c, D]);
    expect((await contactRow(c)).main_phone_e164).toBe(B);
    await db.query("update public.contacts set phone_1 = '(816) 555-0102' where id = $1", [c]);
    expect((await contactRow(c)).main_phone_e164).toBe(B);
  });

  it("a marker that does not match phone_1 cannot be written", async () => {
    const c = await newContact([A, B, null]);
    await db.query("update public.contacts set main_phone_e164 = $2, main_phone_set_at = now() where id = $1", [c, B]);
    const row = await contactRow(c);
    expect(row.main_phone_e164).toBeNull();
    expect(row.main_phone_set_at).toBeNull();
    await db.query("update public.contacts set main_phone_e164 = $2, main_phone_set_at = now() where id = $1", [c, A]);
    expect((await contactRow(c)).main_phone_e164).toBe(A);
  });

  it("an insert with a mismatched or malformed marker is cleared", async () => {
    const id = randomUUID();
    await db.query(
      "insert into public.contacts(id,org_id,first_name,phone_1,phone_1_type,main_phone_e164) values ($1,$2,'T',$3,'mobile',$4)",
      [id, org, A, B],
    );
    expect((await contactRow(id)).main_phone_e164).toBeNull();
    await db.query("update public.contacts set main_phone_e164 = '816-555-0101' where id = $1", [id]);
    expect((await contactRow(id)).main_phone_e164).toBeNull();
  });

  it("existing contacts and untouched writes are unaffected: no marker, no change", async () => {
    const c = await newContact([A, B, null]);
    await db.query("update public.contacts set first_name = 'Renamed', phone_2 = $2 where id = $1", [c, C]);
    const row = await contactRow(c);
    expect(row.main_phone_e164).toBeNull();
    expect([row.phone_1, row.phone_2]).toEqual([A, C]);
  });
});

describe("concurrency (two real connections, committed data)", () => {
  const BARRIER = "hashtextextended('switchboard-global-dnc-write-barrier-v1', 0)";
  type Fixture = { org: string; actor: string; owner: string; contactX: string; contactY: string; property: string };
  const made: Fixture[] = [];

  async function committedFixture(): Promise<Fixture> {
    await db.query("rollback"); // leave the per-test transaction; this suite commits its own rows
    const f: Fixture = { org: randomUUID(), actor: randomUUID(), owner: randomUUID(), contactX: randomUUID(), contactY: randomUUID(), property: randomUUID() };
    made.push(f);
    await db.query("insert into auth.users(id) values ($1),($2)", [f.actor, f.owner]);
    await db.query("insert into public.organizations(id,name) values ($1,$2)", [f.org, `main-phone race ${f.org}`]);
    await db.query("insert into public.memberships(user_id,org_id,role) values ($1,$2,'owner'),($3,$2,'member')", [f.owner, f.org, f.actor]);
    await db.query(
      "insert into public.contacts(id,org_id,first_name,phone_1,phone_2,phone_1_type,phone_2_type) values ($1,$2,'X',$3,$4,'mobile','mobile'),($5,$2,'Y',$6,null,'mobile','mobile')",
      [f.contactX, f.org, "+18165550201", "+18165550202", f.contactY, "+18165550203"],
    );
    await db.query(
      "insert into public.properties(id,org_id,address,city,state,homeowner_contact_id,status) values ($1,$2,'1 Race Way','Kansas City','MO',$3,'new_lead')",
      [f.property, f.org, f.contactX],
    );
    return f;
  }

  async function connect(): Promise<Client> {
    const c = new Client({ connectionString: url });
    await c.connect();
    return c;
  }

  async function waitUntilBlocked(pid: number) {
    for (let i = 0; i < 100; i++) {
      const r = await db.query("select wait_event_type from pg_stat_activity where pid = $1", [pid]);
      if (r.rows[0]?.wait_event_type === "Lock") return;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error("the call never blocked on a lock");
  }

  async function startCall(f: Fixture, c: Client, number: string, property = f.property) {
    await c.query("begin");
    await c.query("set local role service_role");
    const pid = (await c.query("select pg_backend_pid() as pid")).rows[0].pid as number;
    const result = c
      .query("select public.fn_set_contact_main_phone($1,$2,$3,null,$4) as v", [f.org, property, number, f.actor])
      .then(
        (r) => ({ ok: true as const, v: r.rows[0].v }),
        (e: Error) => ({ ok: false as const, message: e.message }),
      );
    return { pid, result };
  }

  afterEach(async () => {
    await db.query("rollback").catch(() => {});
    for (const f of made.splice(0)) {
      await db.query("delete from public.properties where org_id = $1", [f.org]).catch(() => {});
      await db.query("delete from public.contacts where org_id = $1", [f.org]).catch(() => {});
      // The final-owner guard blocks removing an org's last owner; this is throwaway test data in a disposable DB.
      await db.query("set session_replication_role = replica");
      await db.query("delete from public.memberships where org_id = $1", [f.org]);
      await db.query("delete from public.organizations where id = $1", [f.org]);
      await db.query("delete from auth.users where id in ($1,$2)", [f.actor, f.owner]);
      await db.query("reset session_replication_role");
    }
  });

  it("an authenticated org member (fresh session) can still change phone slots, with and without a marker", async () => {
    // A fresh session matters: Postgres caches the trigger's compiled expression per session, so the normalizer's
    // EXECUTE check (revoked from authenticated) only bites on the first call in a session.
    const f = await committedFixture();
    const admin = await connect();
    try {
      await admin.query("begin");
      await admin.query("set local role service_role");
      await admin.query("select public.fn_set_contact_main_phone($1,$2,$3,null,$4)", [f.org, f.property, "+18165550202", f.actor]);
      await admin.query("commit");
    } finally {
      await admin.end();
    }
    const member = await connect();
    try {
      await member.query("begin");
      await member.query("set local role authenticated");
      await member.query("select set_config('request.jwt.claim.role','authenticated',true), set_config('request.jwt.claim.sub',$1,true)", [f.actor]);
      const keep = await member.query("update public.contacts set phone_3 = $2, phone_3_type = 'mobile' where id = $1", [f.contactX, "+18165550204"]);
      const clear = await member.query("update public.contacts set phone_1 = $2, phone_1_type = 'mobile' where id = $1", [f.contactX, "+18165550201"]);
      const plain = await member.query("update public.contacts set phone_2 = $2, phone_2_type = 'mobile' where id = $1", [f.contactY, "+18165550205"]);
      await member.query("commit");
      expect([keep.rowCount, clear.rowCount, plain.rowCount]).toEqual([1, 1, 1]);
    } finally {
      await member.end();
    }
    const x = await db.query("select phone_1, main_phone_e164 from public.contacts where id = $1", [f.contactX]);
    expect(x.rows[0]).toEqual({ phone_1: "+18165550201", main_phone_e164: null });
  });

  it("a homeowner reassignment in flight is waited for, then seen: the old homeowner is not changed", async () => {
    const f = await committedFixture();
    const writer = await connect();
    const caller = await connect();
    try {
      await writer.query("begin");
      await writer.query("update public.properties set homeowner_contact_id = $2 where id = $1", [f.property, f.contactY]);
      const call = await startCall(f, caller, "+18165550202");
      await waitUntilBlocked(call.pid);
      await writer.query("commit");
      const outcome = await call.result;
      expect(outcome).toMatchObject({ ok: false, message: expect.stringContaining("MAIN_PHONE_NO_HOMEOWNER") });
      await caller.query("rollback");
      const x = await db.query("select phone_1, main_phone_e164 from public.contacts where id = $1", [f.contactX]);
      expect(x.rows[0]).toEqual({ phone_1: "+18165550201", main_phone_e164: null });
    } finally {
      await writer.end();
      await caller.end();
    }
  });

  it("with two linked properties, selecting the higher id waits for a holder of the lower id without deadlocking", async () => {
    const f = await committedFixture();
    let other = randomUUID();
    while (other === f.property) other = randomUUID();
    await db.query(
      "insert into public.properties(id,org_id,address,city,state,homeowner_contact_id,status) values ($1,$2,'2 Race Way','Kansas City','MO',$3,'new_lead')",
      [other, f.org, f.contactX],
    );
    const [low, high] = [f.property, other].sort();
    const holder = await connect();
    const caller = await connect();
    try {
      await holder.query("begin");
      await holder.query("select 1 from public.properties where id = $1 for no key update", [low]);
      const call = await startCall(f, caller, "+18165550202", high);
      await waitUntilBlocked(call.pid);
      // The call must be waiting for the LOWER id while holding nothing on the higher one, so the other session can
      // take it too. (Locking the selected property first would hold `high` here and this would be a deadlock.)
      await holder.query("select 1 from public.properties where id = $1 for no key update nowait", [high]);
      await holder.query("commit");
      const outcome = await call.result;
      expect(outcome).toMatchObject({ ok: true, v: { changed: true } });
      await caller.query("commit");
    } finally {
      await holder.end();
      await caller.end();
    }
  });

  it("takes the shared global-DNC write barrier first: an exclusive holder makes it wait, then it succeeds", async () => {
    const f = await committedFixture();
    const holder = await connect();
    const caller = await connect();
    try {
      await holder.query("begin");
      await holder.query(`select pg_catalog.pg_advisory_xact_lock(${BARRIER})`);
      const call = await startCall(f, caller, "+18165550202");
      await waitUntilBlocked(call.pid);
      // Blocked on the barrier means the function holds NO row locks yet: the holder can take the contact row
      // and the property row with NOWAIT. If the barrier were taken after the contact lock, this would fail (55P03).
      await holder.query("select 1 from public.contacts where id = $1 for update nowait", [f.contactX]);
      await holder.query("select 1 from public.properties where id = $1 for no key update nowait", [f.property]);
      await holder.query("commit");
      const outcome = await call.result;
      expect(outcome).toMatchObject({ ok: true, v: { changed: true } });
      await caller.query("commit");
      const x = await db.query("select phone_1, main_phone_e164 from public.contacts where id = $1", [f.contactX]);
      expect(x.rows[0]).toEqual({ phone_1: "+18165550202", main_phone_e164: "+18165550202" });
    } finally {
      await holder.end();
      await caller.end();
    }
  });

  it("two concurrent promotions of the same number both end consistent", async () => {
    const f = await committedFixture();
    const one = await connect();
    const two = await connect();
    try {
      const a = await startCall(f, one, "+18165550202");
      const b = await startCall(f, two, "+18165550202");
      const ra = await a.result;
      await one.query("commit");
      const rb = await b.result;
      await two.query("commit");
      const changed = [ra, rb].map((r) => (r.ok ? r.v.changed : "err"));
      expect(changed.sort()).toEqual([false, true]);
      const x = await db.query("select phone_1, phone_2, main_phone_e164 from public.contacts where id = $1", [f.contactX]);
      expect(x.rows[0]).toEqual({ phone_1: "+18165550202", phone_2: "+18165550201", main_phone_e164: "+18165550202" });
    } finally {
      await one.end();
      await two.end();
    }
  });
});

describe("rollback", () => {
  it("removes the function, trigger and columns, and the migration applies again afterwards", async () => {
    await db.query("rollback");
    await db.query(ROLLBACK);
    const gone = await db.query(
      `select
         (select count(*)::int from information_schema.columns where table_schema='public' and table_name='contacts' and column_name like 'main_phone_%') as cols,
         (select count(*)::int from pg_proc where proname in ('fn_set_contact_main_phone','contacts_main_phone_marker_guard')) as fns,
         (select count(*)::int from pg_trigger where tgname = 'contacts_main_phone_marker_guard') as trg`,
    );
    expect(gone.rows[0]).toEqual({ cols: 0, fns: 0, trg: 0 });
    await db.query(MIGRATION);
    const back = await db.query(
      "select count(*)::int as n from information_schema.columns where table_schema='public' and table_name='contacts' and column_name like 'main_phone_%'",
    );
    expect(back.rows[0].n).toBe(3);
    await db.query("begin");
  });
});
