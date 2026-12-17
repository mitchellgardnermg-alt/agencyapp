import { dropShift } from "@/app/employee/actions";
import { Flash } from "@/components/flash";
import { formatWhen, labelStatus } from "@/lib/format";
import { requireRole } from "@/lib/session";
import { loadWorkspace } from "@/lib/workspace";

export default async function SchedulePage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string }> }) {
  const params = await searchParams;
  const session = await requireRole(["worker"]);
  const { workspace, error } = await loadWorkspace(session.supabase);
  const shifts = workspace?.shifts ?? [];
  const now = new Date();
  return (
    <>
      <Flash error={params.error ?? error ?? undefined} notice={params.notice} />
      <div className="intro"><div><h2>Schedule</h2><p>Shifts the agency has assigned to you. Dropping a future shift reopens the place. Inside the agency cut-off it is flagged.</p></div></div>
      <div className="card">
        {shifts.length === 0 && <p>No assigned shifts yet.</p>}
        {shifts.map((shift) => {
          const upcoming = new Date(shift.startsAt) > now && shift.attendanceStatus !== "clocked_in" && shift.attendanceStatus !== "clocked_out";
          return (
            <div className="clientrow" key={shift.positionId}>
              <div className="grow"><b>{shift.client} · {shift.roleName}</b><span>{shift.venue} · {formatWhen(shift.startsAt)}</span></div>
              <span className="pill">{labelStatus(shift.attendanceStatus)}</span>
              {upcoming && (
                <form action={dropShift} className="form">
                  <label>Reason for dropping
                    <input name="reason" required minLength={2} maxLength={240} />
                  </label>
                  <input type="hidden" name="positionId" value={shift.positionId} />
                  <button className="rowbtn" type="submit">Drop shift</button>
                </form>
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}
