import { formatWhen, labelStatus } from "@/lib/format";
import { openWorkerFrame, workerShifts } from "@/lib/platform/preview";

export const dynamic = "force-dynamic";

export default async function WorkerPreviewSchedule({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const frame = await openWorkerFrame(id);
  if (frame.status !== "ok") return null;
  const shifts = await workerShifts(frame.worker.id);
  return (
    <>
      <div className="intro"><div><h2>Schedule</h2><p>Shifts the agency has assigned to you.</p></div></div>
      <div className="card">
        {shifts.length === 0 && <p>No assigned shifts yet.</p>}
        {shifts.map((shift) => (
          <div className="clientrow" key={shift.positionId}>
            <div className="grow"><b>{shift.client} · {shift.roleName}</b><span>{shift.venue} · {formatWhen(shift.startsAt, frame.worker.timeZone)}</span></div>
            <span className="pill">{labelStatus(shift.attendanceStatus)}</span>
          </div>
        ))}
      </div>
    </>
  );
}
