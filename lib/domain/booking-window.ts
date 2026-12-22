export type BookingWindow = "upcoming" | "in_progress" | "past";

export function bookingWindow(
  booking: { startsAt: string; endsAt: string; status: string },
  now: Date,
): BookingWindow {
  if (booking.status === "cancelled") return "past";
  const start = new Date(booking.startsAt).getTime();
  const end = new Date(booking.endsAt).getTime();
  const timestamp = now.getTime();
  if (end < timestamp) return "past";
  if (start <= timestamp) return "in_progress";
  return "upcoming";
}

export function overlapsDay(startsAt: string, endsAt: string, dayStart: string, dayEnd: string): boolean {
  return new Date(startsAt).getTime() < new Date(dayEnd).getTime()
    && new Date(endsAt).getTime() > new Date(dayStart).getTime();
}

export function pageOffset(value: string | undefined, size: number) {
  const page = Number(value);
  const safe = Number.isInteger(page) && page > 0 ? page : 1;
  return { page: safe, from: (safe - 1) * size, to: safe * size - 1 };
}

export function parseBookingWindow(value: string | undefined): BookingWindow {
  if (value === "in_progress" || value === "past") return value;
  return "upcoming";
}
