import type { SupabaseClient } from "@supabase/supabase-js";

import { LEAD_EVENT_TYPES, recordLeadEvents } from "@/lib/events";
import type { Database } from "@/lib/supabase/types";

type Client = SupabaseClient<Database>;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Every refusal the database can give, plus the two this layer adds. */
export const MAIN_PHONE_ERROR_CODES = [
  "INVALID_INPUT",
  "INVALID_NUMBER",
  "INVALID_SLOT",
  "NOT_MEMBER",
  "NO_HOMEOWNER",
  "TRAINING",
  "DNC_LOCKED",
  "NUMBER_DNC",
  "NUMBER_IN_USE",
  "SLOTS_FULL",
  "QUEUED_MESSAGES",
] as const;
export type MainPhoneErrorCode = (typeof MAIN_PHONE_ERROR_CODES)[number];

export type SetMainPhoneResult =
  | {
      ok: true;
      changed: boolean;
      added: boolean;
      fromSlot: number | null;
      replacedSlot: number | null;
      /** Every property whose homeowner is the changed contact (their pages need a refresh). */
      propertyIds: string[];
    }
  | { ok: false; code: "unauthenticated" | "not_found" | "error" }
  | { ok: false; code: MainPhoneErrorCode };

export type MainPhoneFailureCode = Extract<SetMainPhoneResult, { ok: false }>["code"];

export type SetMainPhoneDeps = {
  /** Session-authenticated user id, or null when signed out. */
  getUserId: () => Promise<string | null>;
  /** Session (RLS-scoped) client: proves the caller can read the lead. */
  sessionClient: Client;
  /** Service-role client: the RPC is service-role only. */
  adminClient: Client;
};

/** Last ten digits of a US number, or null. Used only to compare, never stored. */
export function phoneDigits10(raw: string | null | undefined): string | null {
  const digits = (raw ?? "").replace(/\D/g, "");
  if (digits.length === 10) return digits;
  if (digits.length === 11 && digits.startsWith("1")) return digits.slice(1);
  return null;
}

/** True when the saved number is the one a person marked as main. */
export function isMarkedMainPhone(
  phone: string | null | undefined,
  marker: string | null | undefined,
): boolean {
  const a = phoneDigits10(phone);
  return a !== null && a === phoneDigits10(marker);
}

/** Plain-English sentence for each refusal. Nothing was changed in any of these cases. */
export function mainPhoneErrorText(code: MainPhoneFailureCode): string {
  switch (code) {
    case "unauthenticated":
      return "Sign in again to change phone numbers.";
    case "not_found":
      return "This lead could not be found. Reload the page.";
    case "INVALID_NUMBER":
      return "That is not a valid US phone number.";
    case "INVALID_SLOT":
    case "SLOTS_FULL":
      return "All three numbers are saved. Choose which one to replace.";
    case "NOT_MEMBER":
      return "Only active workspace members can change phone numbers.";
    case "NO_HOMEOWNER":
      return "This lead has no homeowner contact, so there is no number to change.";
    case "TRAINING":
      return "Practice leads cannot be changed.";
    case "DNC_LOCKED":
      return "This lead is permanently locked (Do Not Contact), so its numbers cannot be changed.";
    case "NUMBER_DNC":
      return "That number is on the do-not-contact list, so it was not saved.";
    case "NUMBER_IN_USE":
      return "Another contact already uses that number as its main number. Nothing was changed.";
    case "QUEUED_MESSAGES":
      return "That number still has texts waiting to send. Wait until they are sent, then try again.";
    case "INVALID_INPUT":
    case "error":
    default:
      return "Could not save the number. Nothing was changed. Try again.";
  }
}

function codeFromMessage(message: string | undefined): MainPhoneErrorCode | null {
  const match = /^MAIN_PHONE_([A-Z_]+):/.exec(message ?? "");
  if (!match) return null;
  return (MAIN_PHONE_ERROR_CODES as readonly string[]).includes(match[1])
    ? (match[1] as MainPhoneErrorCode)
    : null;
}

/**
 * Makes `number` the main number of the lead's homeowner (a saved number, or a
 * new one to add). The signed-in user comes from the session, never from the
 * caller's arguments. Every rule (membership, locks, the do-not-contact list,
 * slots, queued texts) is enforced in SQL by fn_set_contact_main_phone; this
 * layer only proves the caller can read the lead, calls the function, and
 * records one lead event per property that shares the homeowner. The event
 * payload carries slots and booleans only, never a phone number.
 */
export async function setMainPhoneCore(
  propertyId: string,
  number: string,
  replaceSlot: number | null,
  deps: SetMainPhoneDeps,
): Promise<SetMainPhoneResult> {
  if (!UUID_PATTERN.test(propertyId)) return { ok: false, code: "not_found" };
  const trimmed = (number ?? "").trim();
  if (trimmed.length === 0 || trimmed.length > 40) return { ok: false, code: "INVALID_NUMBER" };
  if (replaceSlot !== null && ![1, 2, 3].includes(replaceSlot)) return { ok: false, code: "INVALID_SLOT" };

  const userId = await deps.getUserId();
  if (!userId) return { ok: false, code: "unauthenticated" };

  // RLS read: a lead the caller cannot see (or another org's) is "not found".
  const { data: property, error: propertyError } = await deps.sessionClient
    .from("properties")
    .select("id, org_id, homeowner_contact_id")
    .eq("id", propertyId)
    .maybeSingle();
  if (propertyError) return { ok: false, code: "error" };
  if (!property) return { ok: false, code: "not_found" };

  const { data, error } = await deps.adminClient.rpc("fn_set_contact_main_phone", {
    p_org_id: property.org_id,
    p_property_id: property.id,
    p_e164: trimmed,
    p_replace_slot: replaceSlot,
    p_actor: userId,
  });
  if (error) {
    return { ok: false, code: codeFromMessage(error.message) ?? "error" };
  }
  const answer = (data ?? {}) as {
    changed?: boolean;
    from_slot?: number | null;
    added?: boolean;
    replaced_slot?: number | null;
  };
  const changed = answer.changed === true;
  const added = answer.added === true;
  const fromSlot = typeof answer.from_slot === "number" ? answer.from_slot : null;
  const replacedSlot = typeof answer.replaced_slot === "number" ? answer.replaced_slot : null;

  // Pages that show this homeowner: this one and any other property sharing the contact.
  let propertyIds = [property.id];
  if (property.homeowner_contact_id) {
    const { data: linked } = await deps.adminClient
      .from("properties")
      .select("id")
      .eq("org_id", property.org_id)
      .eq("homeowner_contact_id", property.homeowner_contact_id)
      .is("deleted_at", null);
    const ids = (linked ?? []).map((row) => row.id);
    propertyIds = [...new Set([property.id, ...ids])];
  }

  if (changed) {
    await recordLeadEvents(
      propertyIds.map((id) => ({
        propertyId: id,
        actorType: "user" as const,
        actorId: userId,
        eventType: LEAD_EVENT_TYPES.MAIN_PHONE_CHANGED,
        payload: { from_slot: fromSlot, added, replaced_slot: replacedSlot },
      })),
    );
  }

  return { ok: true, changed, added, fromSlot, replacedSlot, propertyIds };
}
