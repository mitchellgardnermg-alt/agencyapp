import { formatWhen, labelStatus, payForMinutes } from "@/lib/format";
import { clientTimesheets, openClientFrame } from "@/lib/platform/preview";

export const dynamic = "force-dynamic";

export default async function ClientPreviewTimesheets({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const frame = await openClientFrame(id);
  if (frame.status !== "ok") return null;
  const rows = await clientTimesheets(frame.client.id);
  return (
    <>
      <div className="intro"><div><h2>Approve hours</h2><p>Approve what was worked, or dispute it with a reason. After you approve, the agency can lock the timesheet. You cannot undo a lock.</p></div></div>
      <div className="card">
        {rows.length === 0 && <p>No completed shifts to review.</p>}
        {rows.map((row) => (
          <div className="approve" key={row.id}>
            <div className="grow">
              <b>{row.worker}</b>
              <span>{row.venue} · {formatWhen(row.startsAt, frame.client.timeZone)} · {row.payableMinutes} payable minutes</span>
            </div>
            <strong>{payForMinutes(row.payableMinutes, row.chargeRate)}</strong>
            <span className="pill">{labelStatus(row.status)}</span>
          </div>
        ))}
      </div>
    </>
  );
}
