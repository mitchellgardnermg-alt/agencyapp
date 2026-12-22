import { dropShift } from "@/app/employee/actions";
import { Flash } from "@/components/flash";
import { loadAgencyTimeZone } from "@/lib/agency-timezone";
import { canDropShift } from "@/lib/domain/drop-shift";
import { scheduleStatus, splitSchedule } from "@/lib/domain/shift-status";
import { formatWhen } from "@/lib/format";
import { requireRole } from "@/lib/session";
import { loadWorkspace } from "@/lib/workspace";

export default async function SchedulePage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string }> }) {
  const params = await searchParams;
  const session = await requireRole(["worker"]);
  const [{ workspace, error }, timeZone] = await Promise.all([
    loadWorkspace(session.supabase),
    loadAgencyTimeZone(session.supabase, session.membership.agency_id),
  ]);
  const shifts = workspace?.shifts ?? [];
  const now = new Date();
  const { upcoming, past } = splitSchedule(shifts, now);
  return (
    <>
      <Flash error={params.error ?? error ?? undefined} notice={params.notice} />
      <div className="intro"><div><h2>Schedule</h2><p>Shifts the agency has assigned to you. Dropping a future shift reopens the place. Inside the agency cut-off it is flagged. Times use {timeZone}.</p></div></div>
      <div className="card">
        <h3>Upcoming</h3>
        {upcoming.length === 0 && <p>No upcoming shifts.</p>}
        {upcoming.map((shift) => {
          const canDrop = canDropShift(shift, now);
          return (
            <div className="clientrow" key={shift.positionId}>
              <div className="grow"><b>{shift.client} · {shift.roleName}</b><span>{shift.venue} · {formatWhen(shift.startsAt, timeZone)} – {formatWhen(shift.endsAt, timeZone)}</span></div>
              <span className="pill">{scheduleStatus(shift, now)}</span>
              {canDrop && (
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
      <div className="card">
        <h3>Past</h3>
        {past.length === 0 && <p>No past shifts yet.</p>}
        {past.map((shift) => (
          <div className="clientrow" key={shift.positionId}>
            <div className="grow"><b>{shift.client} · {shift.roleName}</b><span>{shift.venue} · {formatWhen(shift.startsAt, timeZone)} – {formatWhen(shift.endsAt, timeZone)}</span></div>
            <span className={`pill ${scheduleStatus(shift, now) === "No show" || scheduleStatus(shift, now) === "No clock-in" ? "red" : ""}`}>{scheduleStatus(shift, now)}</span>
          </div>
        ))}
      </div>
    </>
  );
}
