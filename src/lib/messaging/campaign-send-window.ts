import { getQuietHoursLocalTime, type QuietHoursCheck } from "./quiet-hours";

/**
 * Send window for bulk campaign texts only (messages with a `campaign_id`):
 * [10:00, 19:00) in the property state's local time. Replies, drips and
 * reminders keep the wider window in `quiet-hours.ts`.
 */
export const CAMPAIGN_SEND_OPEN_HOUR = 10;
export const CAMPAIGN_SEND_CLOSE_HOUR = 19;

/** Pass `now` in tests to pin a moment; defaults to current time. */
export function checkCampaignSendWindow(
  state: string | null | undefined,
  now?: Date,
): QuietHoursCheck {
  const local = getQuietHoursLocalTime(state, now);
  if (!local) {
    return { ok: false, reason: "unknown_state", localTime: null, zone: null };
  }
  const { hour, localTime, zone } = local;
  return hour >= CAMPAIGN_SEND_OPEN_HOUR && hour < CAMPAIGN_SEND_CLOSE_HOUR
    ? { ok: true, localTime, zone }
    : { ok: false, reason: "outside_window", localTime, zone };
}
