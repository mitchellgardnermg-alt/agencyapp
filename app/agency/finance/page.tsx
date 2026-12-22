import { issueInvoice, raiseInvoice } from "@/app/agency/actions";
import { linePence } from "@/lib/domain/money";
import { Flash } from "@/components/flash";
import { formatPence, formatWhen, invoiceStatusLabel, payForMinutes } from "@/lib/format";
import { one } from "@/lib/rows";
import { requireRole } from "@/lib/session";
import { must } from "@/lib/errors";
import { loadAgencyTimeZone } from "@/lib/agency-timezone";

export default async function FinancePage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string }> }) {
  const params = await searchParams;
  const session = await requireRole(["owner", "admin", "finance"]);
  const canBill = ["owner", "admin", "finance"].includes(session.membership.role);
  const [{ data: timesheets }, { data: clients }, { data: invoices }, timeZone] = await Promise.all([
    must(session.supabase.from("timesheets").select("id, payable_minutes, pay_rate, charge_rate, workers(display_name), clients(company_name), bookings(starts_at)").eq("agency_id", session.membership.agency_id).eq("status", "admin_approved").order("id", { ascending: false })),
    must(session.supabase.from("clients").select("id, company_name").eq("agency_id", session.membership.agency_id).order("company_name")),
    must(session.supabase.from("invoices").select("id, invoice_number, total, status, clients(company_name)").eq("agency_id", session.membership.agency_id).order("id", { ascending: false })),
    loadAgencyTimeZone(session.supabase, session.membership.agency_id),
  ]);
  const rows = timesheets ?? [];
  const wages = rows.reduce((sum, row) => sum + linePence(row.payable_minutes, Number(row.pay_rate)), 0);
  const revenue = rows.reduce((sum, row) => sum + linePence(row.payable_minutes, Number(row.charge_rate)), 0);

  return (
    <>
      <Flash error={params.error} notice={params.notice} />
      <div className="intro"><div><h2>Finance</h2><p>Wages, charges and invoices use only timesheets the client approved and the agency locked.</p></div>{canBill && <div className="tools"><a className="secondary" href="/api/payroll">Payroll CSV</a><a className="secondary" href="/api/payroll?format=generic">Generic payroll</a><a className="secondary" href="/api/payroll?format=xero">Xero-style</a></div>}</div>
      {canBill && (
        <form action={raiseInvoice} className="card form">
          <label>Client
            <select name="clientId" required defaultValue="">
              <option value="" disabled>Choose a client</option>
              {(clients ?? []).map((client) => <option key={client.id} value={client.id}>{client.company_name}</option>)}
            </select>
          </label>
          <div className="modalfoot"><button className="primary" type="submit">Raise VAT invoice</button></div>
        </form>
      )}
      <div className="card">
        {(invoices ?? []).length === 0 && <p>No invoices yet.</p>}
        {(invoices ?? []).map((invoice) => (
          <div className="invoice" key={invoice.id}>
            <div className="grow"><b>{invoice.invoice_number}</b><span>{one(invoice.clients)?.company_name} · {invoiceStatusLabel(invoice.status)}</span></div>
            <strong>{formatPence(Math.round(Number(invoice.total) * 100))}</strong>
            {canBill && invoice.status === "draft" && (
              <form action={issueInvoice}>
                <input type="hidden" name="invoiceId" value={invoice.id} />
                <button className="rowbtn" type="submit">Issue to client</button>
              </form>
            )}
            <a href={`/api/invoices/${invoice.id}`}>PDF</a>
          </div>
        ))}
      </div>
      <div className="metrics">
        <div className="metric"><span>Locked wages</span><b>{formatPence(wages)}</b><small>Worker pay</small></div>
        <div className="metric"><span>Locked charges</span><b>{formatPence(revenue)}</b><small>Client charge</small></div>
        <div className="metric"><span>Margin</span><b>{formatPence(revenue - wages)}</b><small>{rows.length} locked timesheet{rows.length === 1 ? "" : "s"}</small></div>
      </div>
      <div className="card table desktop-records">
        <table>
          <thead><tr><th>Worker</th><th>Client</th><th>When</th><th>Pay</th><th>Charge</th></tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={5}><b>No locked timesheets</b><span>Payroll export will use this list once hours are locked.</span></td></tr>}
            {rows.map((row) => (
              <tr key={row.id}>
                <td><b>{one(row.workers)?.display_name}</b></td>
                <td>{one(row.clients)?.company_name}</td>
                <td>{one(row.bookings)?.starts_at ? formatWhen(one(row.bookings)!.starts_at, timeZone) : ""}</td>
                <td>{payForMinutes(row.payable_minutes, Number(row.pay_rate))}</td>
                <td>{payForMinutes(row.payable_minutes, Number(row.charge_rate))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="recordcards">
        {rows.length === 0 && <div className="card"><p>No locked timesheets. Payroll export will use this list once hours are locked.</p></div>}
        {rows.map((row) => (
          <div className="card bookingcard" key={row.id}>
            <b>{one(row.workers)?.display_name} · {one(row.clients)?.company_name}</b>
            <span>{one(row.bookings)?.starts_at ? formatWhen(one(row.bookings)!.starts_at, timeZone) : ""}</span>
            <span>{payForMinutes(row.payable_minutes, Number(row.pay_rate))} pay · {payForMinutes(row.payable_minutes, Number(row.charge_rate))} charge</span>
          </div>
        ))}
      </div>
    </>
  );
}
