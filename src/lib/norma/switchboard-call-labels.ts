import type { NormaCall } from "./switchboard-calls";

/**
 * Every word the lead page shows for a Norma call kept in Switchboard. The
 * wording is the owner's: change it only with his approval.
 */
const RESULT_LINES: Record<NonNullable<NormaCall["result"]>, string> = {
  transferred: "Norma called — transferred to you",
  abandoned_transfer: "Norma called — seller said yes, hung up during transfer",
  closer_unavailable: "Norma called — seller said yes, transfer not answered",
  voicemail: "Norma called — voicemail",
  no_answer: "Norma called — no answer",
  busy: "Norma called — no answer",
  declined_transfer: "Norma called — bad time",
  stop_requested: "Norma called — asked not to call",
  wrong_number: "Norma called — wrong number",
  unknown: "Norma called — result unknown",
  failed: "Norma call failed",
};

export const NORMA_CALL_TRANSFERRED_MARKER = "Transferred to you";
export const NORMA_CALLS_SHOW_OLDER = "Show older Norma calls";
export const NORMA_CALLS_LOAD_ERROR = "Norma calls could not be loaded";
export const NORMA_CALL_LISTEN = "Listen";

export function normaCallLine(call: Pick<NormaCall, "status" | "result">): string {
  if (call.status === "checking") return "Norma called — result not in yet";
  if (call.status === "unconfirmed") return "Norma may have called — not confirmed";
  // An ended call with no recorded result reads as unknown.
  return RESULT_LINES[call.result ?? "unknown"];
}
