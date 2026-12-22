import { formatPounds, formatWhen } from "@/lib/format";
import { openWorkerFrame, workerShifts } from "@/lib/platform/preview";

export const dynamic = "force-dynamic";

export default async function WorkerPreviewHome({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const frame = await openWorkerFrame(id);
  if (frame.status !== "ok") return null;
  const shifts = await workerShifts(frame.worker.id);
  const next = shifts.find((shift) => shift.attendanceStatus !== "completed") ?? null;
  return (
    <>
      <div className="intro"><div><h2>Your next shift</h2><p>Clock in when you arrive. Clock out when you leave. The break on the booking is deducted before the client sees the hours.</p></div></div>
      {!next && (
        <div className="card">
          <h3>No shift to clock</h3>
          <p>When the agency assigns you, the shift appears here with its venue and pay.</p>
        </div>
      )}
      {next && (
        <div className="card">
          <h3>{next.client}</h3>
          <p>{next.roleName} · {next.venue}</p>
          <div className="facts">
            <span>{formatWhen(next.startsAt, frame.worker.timeZone)} – {formatWhen(next.endsAt, frame.worker.timeZone)}</span>
            <span>{next.addressLine || "Address on the booking"}</span>
            <span>{next.uniform || "Follow the venue instructions"}</span>
            <span>{formatPounds(next.payRate)} per hour</span>
          </div>
          <p>Clock-in stays on the worker&apos;s own phone.</p>
        </div>
      )}
    </>
  );
}
