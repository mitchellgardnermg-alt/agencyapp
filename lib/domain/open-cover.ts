export function isStillToFill(
  input: { positionStatus: string; bookingStatus?: string | null; endsAt?: string | null },
  now: Date,
): boolean {
  if (input.positionStatus !== "open" && input.positionStatus !== "offered") return false;
  if (input.bookingStatus === "cancelled") return false;
  if (!input.endsAt) return false;
  const endsAt = new Date(input.endsAt).getTime();
  return !Number.isNaN(endsAt) && endsAt > now.getTime();
}
