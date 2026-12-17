import { formatDate, formatPence, invoiceStatusLabel } from "@/lib/format";
import { clientInvoices, openClientFrame } from "@/lib/platform/preview";

export const dynamic = "force-dynamic";

export default async function ClientPreviewInvoices({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const frame = await openClientFrame(id);
  if (frame.status !== "ok") return null;
  const invoices = await clientInvoices(frame.client.id);
  return (
    <>
      <div className="intro"><div><h2>Invoices</h2><p>Each invoice is raised from hours you approved and the agency locked. VAT is the agency rate.</p></div></div>
      <div className="card">
        {invoices.length === 0 && <p>No invoices yet.</p>}
        {invoices.map((invoice) => (
          <div className="invoice" key={invoice.id}>
            <div className="grow">
              <b>{invoice.number}</b>
              <span>Issued {formatDate(invoice.issueDate) || "—"} · due {formatDate(invoice.dueDate) || "—"} · net {formatPence(Math.round(invoice.subtotal * 100))} · VAT {formatPence(Math.round(invoice.vat * 100))}</span>
            </div>
            <strong>{formatPence(Math.round(invoice.total * 100))}</strong>
            <span className="pill">{invoiceStatusLabel(invoice.status)}</span>
            <a href={`/api/invoices/${invoice.id}`}>PDF</a>
          </div>
        ))}
      </div>
    </>
  );
}
