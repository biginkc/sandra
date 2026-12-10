import type { SupabaseClient } from "@supabase/supabase-js";

import { LEAD_EVENT_TYPES, recordLeadEvents } from "@/lib/events";
import type { Database } from "@/lib/supabase/types";

import {
  MAIN_PHONE_ERROR_CODES,
  type MainPhoneErrorCode,
  type SetMainPhoneResult,
} from "./main-phone-shared";

type Client = SupabaseClient<Database>;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export * from "./main-phone-shared";

export type SetMainPhoneDeps = {
  /** Session-authenticated user id, or null when signed out. */
  getUserId: () => Promise<string | null>;
  /** Session (RLS-scoped) client: proves the caller can read the lead. */
  sessionClient: Client;
  /** Service-role client: the RPC is service-role only. */
  adminClient: Client;
};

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
  replaceNumber: string | null,
  deps: SetMainPhoneDeps,
): Promise<SetMainPhoneResult> {
  if (!UUID_PATTERN.test(propertyId)) return { ok: false, code: "not_found" };
  const trimmed = (number ?? "").trim();
  if (trimmed.length === 0 || trimmed.length > 40) return { ok: false, code: "INVALID_NUMBER" };
  const replaceTrimmed = replaceNumber === null ? null : replaceNumber.trim();
  if (replaceTrimmed !== null && (replaceTrimmed.length === 0 || replaceTrimmed.length > 40)) {
    return { ok: false, code: "REPLACE_STALE" };
  }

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
    p_replace_e164: replaceTrimmed,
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
