import { linePence } from "@/lib/domain/money";
import { Flash } from "@/components/flash";
import { formatPence, formatWhen, payForMinutes } from "@/lib/format";
import { one } from "@/lib/rows";
import { requireRole } from "@/lib/session";

export default async function FinancePage({ searchParams }: { searchParams: Promise<{ notice?: string }> }) {
  const params = await searchParams;
  const session = await requireRole(["owner", "admin", "finance", "scheduler"]);
  const { data: timesheets } = await session.supabase.from("timesheets").select("id, payable_minutes, pay_rate, charge_rate, workers(display_name), clients(company_name), bookings(starts_at)").eq("agency_id", session.membership.agency_id).eq("status", "admin_approved").order("id", { ascending: false });
  const rows = timesheets ?? [];
  const wages = rows.reduce((sum, row) => sum + linePence(row.payable_minutes, Number(row.pay_rate)), 0);
  const revenue = rows.reduce((sum, row) => sum + linePence(row.payable_minutes, Number(row.charge_rate)), 0);

  return (
    <>
      <Flash notice={params.notice} />
      <div className="intro"><div><h2>Finance</h2><p>These figures use only timesheets the client approved and the agency locked. Nothing here is estimated from sample shifts.</p></div></div>
      <div className="metrics">
        <div className="metric"><span>Locked wages</span><b>{formatPence(wages)}</b><small>Worker pay</small></div>
        <div className="metric"><span>Locked charges</span><b>{formatPence(revenue)}</b><small>Client charge</small></div>
        <div className="metric"><span>Margin</span><b>{formatPence(revenue - wages)}</b><small>{rows.length} locked timesheet{rows.length === 1 ? "" : "s"}</small></div>
      </div>
      <div className="card table">
        <table>
          <thead><tr><th>Worker</th><th>Client</th><th>When</th><th>Pay</th><th>Charge</th></tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={5}><b>No locked timesheets</b><span>Payroll export will use this list once hours are locked.</span></td></tr>}
            {rows.map((row) => (
              <tr key={row.id}>
                <td><b>{one(row.workers)?.display_name}</b></td>
                <td>{one(row.clients)?.company_name}</td>
                <td>{one(row.bookings)?.starts_at ? formatWhen(one(row.bookings)!.starts_at) : ""}</td>
                <td>{payForMinutes(row.payable_minutes, Number(row.pay_rate))}</td>
                <td>{payForMinutes(row.payable_minutes, Number(row.charge_rate))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
