import { loadAgencyTimeZone } from "@/lib/agency-timezone";
import { linePence } from "@/lib/domain/money";
import { formatPence, formatWhen, labelStatus, payForMinutes } from "@/lib/format";
import { requireRole } from "@/lib/session";
import { loadWorkspace } from "@/lib/workspace";

export default async function EarningsPage() {
  const session = await requireRole(["worker"]);
  const [{ workspace, error }, timeZone] = await Promise.all([
    loadWorkspace(session.supabase),
    loadAgencyTimeZone(session.supabase, session.membership.agency_id),
  ]);
  const rows = workspace?.timesheets ?? [];
  const locked = rows.filter((row) => row.status === "admin_approved");
  const total = locked.reduce((sum, row) => sum + linePence(row.payableMinutes, row.payRate ?? 0), 0);

  return (
    <>
      {error && <p className="form-error">{error}</p>}
      <div className="intro"><div><h2>Earnings</h2><p>The total is locked pay only, after the client approved the hours. Times use {timeZone}.</p></div></div>
      <div className="metric"><span>Locked pay</span><b>{formatPence(total)}</b><small>{locked.length} timesheet{locked.length === 1 ? "" : "s"}</small></div>
      <div className="card">
        {rows.length === 0 && <p>No timesheets yet.</p>}
        {rows.map((row) => (
          <div className="invoice" key={row.id}>
            <div className="grow"><b>{row.client} · {row.venue}</b><span>{formatWhen(row.startsAt, timeZone)}</span></div>
            <strong>{payForMinutes(row.payableMinutes, row.payRate ?? 0)}</strong>
            <span className="pill">{labelStatus(row.status)}</span>
          </div>
        ))}
      </div>
    </>
  );
}
