type ShiftWindow = {
  startsAt: string;
  endsAt: string;
  attendanceStatus: string;
};

export function actionableShift<T extends ShiftWindow>(shifts: T[], now: Date): T | undefined {
  const clockedIn = shifts.find((shift) => shift.attendanceStatus === "clocked_in");
  if (clockedIn) return clockedIn;
  const timestamp = now.getTime();
  return shifts.find((shift) => {
    if (shift.attendanceStatus === "completed") return false;
    const endsAt = new Date(shift.endsAt).getTime();
    return endsAt >= timestamp - 12 * 60 * 60 * 1000;
  });
}
