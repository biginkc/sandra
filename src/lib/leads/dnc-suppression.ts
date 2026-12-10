/**
 * A "dnc" outcome commits the property lock first, then records the SMS
 * opt-out, consent event and drip stop. If those later steps fail the save
 * returns `committed: true` and the contract is "retry the same dnc save".
 * This detects that half-done state from data the screens already load, so
 * the locked views can keep offering the retry.
 */
export function isDncSuppressionIncomplete(input: {
  outreachDispo: string | null | undefined;
  hasContact: boolean;
  contactBlocked: boolean;
  smsConsentState: string | null | undefined;
  hasLiveDrip: boolean;
}): boolean {
  if (input.outreachDispo !== "dnc" || !input.hasContact) return false;
  return (
    !input.contactBlocked ||
    input.smsConsentState !== "opted_out" ||
    input.hasLiveDrip
  );
}
