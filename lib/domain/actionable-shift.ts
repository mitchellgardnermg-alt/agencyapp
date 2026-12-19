type ShiftWindow = {
  startsAt: string;
  endsAt: string;
  attendanceStatus: string;
};

const CLOCK_IN_LEAD_MS = 4 * 60 * 60 * 1000;
const MISSED_GRACE_MS = 30 * 60 * 1000;
const OPEN_CLOCK_MS = 12 * 60 * 60 * 1000;

export function actionableShift<T extends ShiftWindow>(shifts: T[], now: Date): T | undefined {
  const timestamp = now.getTime();
  const stillClocked = shifts.find((shift) => {
    if (shift.attendanceStatus !== "clocked_in") return false;
    return new Date(shift.endsAt).getTime() + OPEN_CLOCK_MS >= timestamp;
  });
  if (stillClocked) return stillClocked;

  const waiting = shifts
    .filter((shift) => {
      if (shift.attendanceStatus === "completed" || shift.attendanceStatus === "clocked_in") return false;
      return new Date(shift.endsAt).getTime() + MISSED_GRACE_MS >= timestamp;
    })
    .sort((left, right) => new Date(left.startsAt).getTime() - new Date(right.startsAt).getTime());

  const windowOpen = waiting.find((shift) => {
    const startsAt = new Date(shift.startsAt).getTime();
    const endsAt = new Date(shift.endsAt).getTime();
    return timestamp >= startsAt - CLOCK_IN_LEAD_MS && timestamp <= endsAt;
  });
  return windowOpen ?? waiting[0];
}
