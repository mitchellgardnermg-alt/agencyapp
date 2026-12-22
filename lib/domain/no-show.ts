export function canRecordNoShow(
  input: {
    startsAt: string;
    endsAt: string;
    positionStatus: string;
    clockedInAt?: string | null;
    bookingStatus?: string;
    noShowRecordedAt?: string | null;
  },
  now: Date,
): boolean {
  if (input.bookingStatus === "cancelled") return false;
  if (input.positionStatus !== "assigned") return false;
  if (input.clockedInAt) return false;
  if (input.noShowRecordedAt) return false;
  const endsAt = new Date(input.endsAt).getTime();
  return !Number.isNaN(endsAt) && now.getTime() >= endsAt;
}
