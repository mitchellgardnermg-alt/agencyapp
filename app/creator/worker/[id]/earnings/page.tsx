import { linePence } from "@/lib/domain/money";
import { formatPence, formatWhen, labelStatus, payForMinutes } from "@/lib/format";
import { openWorkerFrame, workerEarnings } from "@/lib/platform/preview";

export const dynamic = "force-dynamic";

export default async function WorkerPreviewEarnings({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const frame = await openWorkerFrame(id);
  if (frame.status !== "ok") return null;
  const rows = await workerEarnings(frame.worker.id);
  const locked = rows.filter((row) => row.status === "admin_approved");
  const total = locked.reduce((sum, row) => sum + linePence(row.payableMinutes, row.payRate), 0);
  return (
    <>
      <div className="intro"><div><h2>Earnings</h2><p>The total is locked pay only, after the client approved the hours.</p></div></div>
      <div className="metric"><span>Locked pay</span><b>{formatPence(total)}</b><small>{locked.length} timesheet{locked.length === 1 ? "" : "s"}</small></div>
      <div className="card">
        {rows.length === 0 && <p>No timesheets yet.</p>}
        {rows.map((row) => (
          <div className="invoice" key={row.id}>
            <div className="grow"><b>{row.client} · {row.venue}</b><span>{formatWhen(row.startsAt, frame.worker.timeZone)}</span></div>
            <strong>{payForMinutes(row.payableMinutes, row.payRate)}</strong>
            <span className="pill">{labelStatus(row.status)}</span>
          </div>
        ))}
      </div>
    </>
  );
}
