export const MISSED_CHECKIN_GRACE_MS = 15 * 60 * 1000;

export function isMissedCheckIn(
  input: {
    startsAt: string;
    positionStatus: string;
    clockedInAt?: string | null;
    bookingStatus?: string;
  },
  now: Date,
): boolean {
  if (input.bookingStatus === "cancelled") return false;
  if (input.positionStatus !== "assigned") return false;
  if (input.clockedInAt) return false;
  return now.getTime() >= new Date(input.startsAt).getTime() + MISSED_CHECKIN_GRACE_MS;
}
