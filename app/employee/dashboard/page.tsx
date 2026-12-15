import { ClockPanel } from "@/components/clock-panel";
import { formatPounds } from "@/lib/format";
import { requireRole } from "@/lib/session";
import { loadWorkspace } from "@/lib/workspace";

export default async function EmployeeHome() {
  const session = await requireRole(["worker"]);
  const { workspace, error } = await loadWorkspace(session.supabase);
  const shifts = workspace?.shifts ?? [];
  const next = shifts.find((shift) => shift.attendanceStatus !== "completed") ?? null;

  return (
    <>
      {error && <p className="form-error">{error}</p>}
      <div className="intro"><div><h2>Your next shift</h2><p>Clock in when you arrive. Clock out when you leave. The break on the booking is deducted before the client sees the hours.</p></div></div>
      <ClockPanel shift={next} />
      {next && <p>Estimated pay uses your rate of {formatPounds(next.payRate)} per hour, before the unpaid break.</p>}
    </>
  );
}
