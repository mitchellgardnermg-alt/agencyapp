import { reviewTimesheet } from "@/app/agency/actions";
import { Flash } from "@/components/flash";
import { formatWhen, labelStatus, payForMinutes } from "@/lib/format";
import { must } from "@/lib/errors";
import { one } from "@/lib/rows";
import { requireRole } from "@/lib/session";

export default async function TimesheetsPage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string }> }) {
  const params = await searchParams;
  const session = await requireRole(["owner", "admin", "scheduler", "finance"]);
  const [{ data: timesheets }, { data: agency }] = await Promise.all([
    must(session.supabase.from("timesheets").select("id, status, worked_minutes, payable_minutes, break_minutes, pay_rate, charge_rate, dispute_reason, workers(display_name), bookings(starts_at, venues(name)), clients(company_name)").eq("agency_id", session.membership.agency_id).order("id", { ascending: false }).limit(100)),
    must(session.supabase.from("agencies").select("timezone").eq("id", session.membership.agency_id).single()),
  ]);
  const canLock = ["owner", "admin", "finance"].includes(session.membership.role);
  const timeZone = agency?.timezone || "Europe/London";
  const rows = timesheets ?? [];

  return (
    <>
      <Flash error={params.error} notice={params.notice} />
      <div className="intro"><div><h2>Timesheets</h2><p>The client approves hours first. Owner, admin or finance can lock them for payroll only after that. Locked rows cannot move backwards. Times use {timeZone}.</p></div></div>
      <div className="card table desktop-records">
        <table>
          <thead><tr><th>Worker</th><th>Shift</th><th>Payable</th><th>Pay</th><th>Charge</th><th>Status</th><th></th></tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={7}><b>No timesheets yet</b><span>They appear when a worker clocks out.</span></td></tr>}
            {rows.map((sheet) => (
              <tr key={sheet.id}>
                <td><b>{one(sheet.workers)?.display_name}</b><span>{sheet.dispute_reason || ""}</span></td>
                <td><b>{one(sheet.clients)?.company_name}</b><span>{one(one(sheet.bookings)?.venues)?.name} · {one(sheet.bookings)?.starts_at ? formatWhen(one(sheet.bookings)!.starts_at, timeZone) : ""}</span></td>
                <td><b>{sheet.payable_minutes} min</b><span>{sheet.break_minutes} min break</span></td>
                <td>{payForMinutes(sheet.payable_minutes, Number(sheet.pay_rate))}</td>
                <td>{payForMinutes(sheet.payable_minutes, Number(sheet.charge_rate))}</td>
                <td><span className="pill">{labelStatus(sheet.status)}</span></td>
                <td>
                  {canLock && sheet.status === "client_approved" && (
                    <form action={reviewTimesheet}><input type="hidden" name="timesheetId" value={sheet.id} /><button className="rowbtn" name="decision" value="approve" type="submit">Lock for payroll</button></form>
                  )}
                  {canLock && sheet.status === "client_disputed" && (
                    <form action={reviewTimesheet}><input type="hidden" name="timesheetId" value={sheet.id} /><button className="rowbtn" name="decision" value="reject" type="submit">Reject dispute</button></form>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="recordcards">
        {rows.length === 0 && <div className="card"><p>No timesheets yet. They appear when a worker clocks out.</p></div>}
        {rows.map((sheet) => (
          <div className="card bookingcard" key={sheet.id}>
            <b>{one(sheet.workers)?.display_name} · {one(sheet.clients)?.company_name}</b>
            <span>{one(one(sheet.bookings)?.venues)?.name} · {one(sheet.bookings)?.starts_at ? formatWhen(one(sheet.bookings)!.starts_at, timeZone) : ""}</span>
            <span>{sheet.payable_minutes} min · {payForMinutes(sheet.payable_minutes, Number(sheet.pay_rate))} pay · {payForMinutes(sheet.payable_minutes, Number(sheet.charge_rate))} charge</span>
            {sheet.dispute_reason && <span>{sheet.dispute_reason}</span>}
            <span className="pill">{labelStatus(sheet.status)}</span>
            {canLock && sheet.status === "client_approved" && (
              <form action={reviewTimesheet}><input type="hidden" name="timesheetId" value={sheet.id} /><button className="rowbtn" name="decision" value="approve" type="submit">Lock for payroll</button></form>
            )}
            {canLock && sheet.status === "client_disputed" && (
              <form action={reviewTimesheet}><input type="hidden" name="timesheetId" value={sheet.id} /><button className="rowbtn" name="decision" value="reject" type="submit">Reject dispute</button></form>
            )}
          </div>
        ))}
      </div>
    </>
  );
}
