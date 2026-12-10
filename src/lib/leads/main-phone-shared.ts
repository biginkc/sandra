// Client-safe half of "Make main number": codes, result types and display helpers. No server imports here;
// the lead-page client component imports this file. The server core lives in main-phone.ts.

/** Every refusal the database can give, plus the two this layer adds. */
export const MAIN_PHONE_ERROR_CODES = [
  "INVALID_INPUT",
  "INVALID_NUMBER",
  "NOT_MEMBER",
  "NO_HOMEOWNER",
  "TRAINING",
  "DNC_LOCKED",
  "NUMBER_DNC",
  "NUMBER_IN_USE",
  "SLOTS_FULL",
  "QUEUED_MESSAGES",
  "REPLACE_STALE",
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
    case "REPLACE_STALE":
      return "The saved numbers changed. Check them and try again.";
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
