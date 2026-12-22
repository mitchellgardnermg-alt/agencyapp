const DONE = new Set(["completed", "approved", "adjustment_requested"]);

export function scheduleStatus(
  shift: {
    startsAt: string;
    endsAt: string;
    attendanceStatus: string;
    noShowRecordedAt?: string | null;
  },
  now: Date,
): string {
  if (shift.noShowRecordedAt) return "No show";
  if (DONE.has(shift.attendanceStatus) || shift.attendanceStatus === "clocked_out") return "Completed";
  if (shift.attendanceStatus === "clocked_in" || shift.attendanceStatus === "on_break") {
    return new Date(shift.endsAt).getTime() < now.getTime() ? "Clocked in" : "On shift";
  }
  if (new Date(shift.endsAt).getTime() < now.getTime()) return "No clock-in";
  if (new Date(shift.startsAt).getTime() <= now.getTime()) return "Not clocked in";
  return "Not started";
}

export function splitSchedule<T extends { startsAt: string; endsAt: string }>(shifts: T[], now: Date) {
  const upcoming: T[] = [];
  const past: T[] = [];
  for (const shift of shifts) {
    if (new Date(shift.endsAt).getTime() >= now.getTime()) upcoming.push(shift);
    else past.push(shift);
  }
  upcoming.sort((left, right) => new Date(left.startsAt).getTime() - new Date(right.startsAt).getTime());
  past.sort((left, right) => new Date(right.startsAt).getTime() - new Date(left.startsAt).getTime());
  return { upcoming, past };
}
