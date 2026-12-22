import { reviewTimesheet } from "@/app/agency/actions";
import { Flash } from "@/components/flash";
import { loadAgencyTimeZone } from "@/lib/agency-timezone";
import { formatWhen, labelStatus, payForMinutes } from "@/lib/format";
import { requireRole } from "@/lib/session";
import { loadWorkspace } from "@/lib/workspace";

export default async function ClientTimesheetsPage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string }> }) {
  const params = await searchParams;
  const session = await requireRole(["client"]);
  const [{ workspace, error }, timeZone] = await Promise.all([
    loadWorkspace(session.supabase),
    loadAgencyTimeZone(session.supabase, session.membership.agency_id),
  ]);
  const rows = workspace?.timesheets ?? [];
  return (
    <>
      <Flash error={params.error} notice={params.notice} />
      {error && <p className="form-error">{error}</p>}
      <div className="intro"><div><h2>Approve hours</h2><p>Approve what was worked, or dispute it with a reason. After you approve, the agency can lock the timesheet. You cannot undo a lock. Times use {timeZone}.</p></div></div>
      <div className="card">
        {rows.length === 0 && <p>No completed shifts to review.</p>}
        {rows.map((row) => (
          <div className="approve" key={row.id}>
            <div className="grow">
              <b>{row.worker}</b>
              <span>{row.venue} · {formatWhen(row.startsAt, timeZone)} · {row.payableMinutes} payable minutes</span>
            </div>
            <strong>{payForMinutes(row.payableMinutes, row.chargeRate ?? 0)}</strong>
            {row.status === "worker_submitted" ? (
              <form action={reviewTimesheet} className="approve-actions">
                <input type="hidden" name="timesheetId" value={row.id} />
                <input name="reason" placeholder="Dispute reason" />
                <button className="secondary" name="decision" value="dispute" type="submit">Dispute</button>
                <button className="primary" name="decision" value="approve" type="submit">Approve</button>
              </form>
            ) : row.status === "client_disputed" ? (
              <form action={reviewTimesheet}>
                <input type="hidden" name="timesheetId" value={row.id} />
                <button className="primary" name="decision" value="approve" type="submit">Approve instead</button>
              </form>
            ) : <span className="pill">{labelStatus(row.status)}</span>}
          </div>
        ))}
      </div>
    </>
  );
}
