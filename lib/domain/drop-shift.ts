const CLOSED_ATTENDANCE = new Set(["clocked_in", "clocked_out", "completed"]);

export function canDropShift(
  shift: { startsAt: string; attendanceStatus: string },
  now: Date,
): boolean {
  if (CLOSED_ATTENDANCE.has(shift.attendanceStatus)) return false;
  return new Date(shift.startsAt).getTime() > now.getTime();
}
