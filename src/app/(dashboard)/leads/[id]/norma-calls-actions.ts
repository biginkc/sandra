"use server";

import {
  fetchNormaCalls,
  isNormaCallsCursor,
  type NormaCallsResult,
} from "@/lib/norma/switchboard-calls";
import { createClient } from "@/lib/supabase/server";

/**
 * Next page of Switchboard's Norma calls. Switchboard does not know who is
 * asking, so the caller's own session must be able to read the property first.
 */
export async function loadOlderNormaCalls(
  propertyId: string,
  cursor: string,
): Promise<NormaCallsResult> {
  try {
    if (typeof propertyId !== "string" || !isNormaCallsCursor(cursor)) return { state: "error" };
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("properties")
      .select("id")
      .eq("id", propertyId)
      .maybeSingle();
    if (error || !data) return { state: "error" };
    return await fetchNormaCalls(data.id, cursor);
  } catch {
    return { state: "error" };
  }
}
