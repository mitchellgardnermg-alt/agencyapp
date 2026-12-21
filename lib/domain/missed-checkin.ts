export const MISSED_CHECKIN_GRACE_MS = 15 * 60 * 1000;

export function isMissedCheckIn(
  input: {
    startsAt: string;
    endsAt?: string | null;
    positionStatus: string;
    clockedInAt?: string | null;
    bookingStatus?: string;
  },
  now: Date,
): boolean {
  if (input.bookingStatus === "cancelled") return false;
  if (input.positionStatus !== "assigned") return false;
  if (input.clockedInAt) return false;
  const startsAt = new Date(input.startsAt).getTime();
  if (Number.isNaN(startsAt) || now.getTime() < startsAt + MISSED_CHECKIN_GRACE_MS) return false;
  if (!input.endsAt) return true;
  const endsAt = new Date(input.endsAt).getTime();
  if (Number.isNaN(endsAt)) return true;
  return now.getTime() < endsAt;
}
