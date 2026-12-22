export function clientShiftProgress(
  input: {
    startsAt: string;
    endsAt: string;
    attendanceStatus?: string | null;
    clockedInAt?: string | null;
    clockedOutAt?: string | null;
    noShow?: boolean | null;
  },
  now: Date,
): string {
  if (input.noShow) return "No show";
  if (input.clockedOutAt || input.attendanceStatus === "completed" || input.attendanceStatus === "approved") return "Finished";
  if (input.clockedInAt || input.attendanceStatus === "clocked_in" || input.attendanceStatus === "on_break") return "Checked in";
  if (new Date(input.endsAt).getTime() < now.getTime()) return "Did not clock in";
  if (new Date(input.startsAt).getTime() <= now.getTime()) return "Not arrived";
  return "Due";
}
