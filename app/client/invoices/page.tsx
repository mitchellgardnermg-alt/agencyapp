import { formatDate, formatPence } from "@/lib/format";
import { requireRole } from "@/lib/session";
import { must } from "@/lib/errors";

export default async function ClientInvoicesPage() {
  const session = await requireRole(["client"]);
  const clientId = session.membership.client_id;
  const { data: invoices } = clientId
    ? await must(session.supabase.from("invoices").select("id, invoice_number, status, issue_date, due_date, subtotal, vat_amount, total").eq("client_id", clientId).in("status", ["sent", "part_paid", "paid", "overdue"]).order("id", { ascending: false }))
    : { data: [] };

  return (
    <>
      <div className="intro"><div><h2>Invoices</h2><p>Each invoice is raised from hours you approved and the agency locked. VAT is the agency rate.</p></div></div>
      <div className="card">
        {(invoices ?? []).length === 0 && <p>No invoices yet.</p>}
        {(invoices ?? []).map((invoice) => (
          <div className="invoice" key={invoice.id}>
            <div className="grow">
              <b>{invoice.invoice_number}</b>
              <span>Issued {formatDate(invoice.issue_date)} · due {formatDate(invoice.due_date)} · net {formatPence(Math.round(Number(invoice.subtotal) * 100))} · VAT {formatPence(Math.round(Number(invoice.vat_amount) * 100))}</span>
            </div>
            <strong>{formatPence(Math.round(Number(invoice.total) * 100))}</strong>
            <a href={`/api/invoices/${invoice.id}`}>PDF</a>
          </div>
        ))}
      </div>
    </>
  );
}
