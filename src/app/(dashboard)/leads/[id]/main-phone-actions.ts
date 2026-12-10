"use server";

import { revalidatePath } from "next/cache";

import { reportError } from "@/lib/errors/report";
import { setMainPhoneCore, type SetMainPhoneResult } from "@/lib/leads/main-phone";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

/**
 * "Make main number" and "Add number" on the lead page. Session-authenticated;
 * every other rule is enforced in SQL (see fn_set_contact_main_phone).
 * `number` is a saved number or a new one; `replaceNumber` (the saved NUMBER to
 * drop, not a slot) is only needed when three numbers are already saved and a
 * new one is being added.
 */
export async function setMainPhone(
  propertyId: string,
  number: string,
  replaceNumber: string | null,
): Promise<SetMainPhoneResult> {
  try {
    const sessionClient = await createClient();
    const result = await setMainPhoneCore(propertyId, number, replaceNumber, {
      getUserId: async () => {
        const {
          data: { user },
          error,
        } = await sessionClient.auth.getUser();
        return error || !user ? null : user.id;
      },
      sessionClient,
      adminClient: createAdminClient(),
    });
    if (result.ok) {
      for (const id of result.propertyIds) revalidatePath(`/leads/${id}`);
    }
    return result;
  } catch (error) {
    reportError(error, { tags: { surface: "set_main_phone" }, extra: { propertyId } });
    return { ok: false, code: "error" };
  }
}
