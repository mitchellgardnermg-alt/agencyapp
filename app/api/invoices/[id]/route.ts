import { NextResponse } from "next/server";
import { invoicePdf } from "@/lib/invoices/pdf";
import { one } from "@/lib/rows";
import { createClient } from "@/lib/supabase/server";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const invoiceId = Number(id);
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });

  const { data: invoice } = await supabase
    .from("invoices")
    .select("id, invoice_number, issue_date, due_date, subtotal, vat_amount, total, agencies(name, vat_rate), clients(company_name), invoice_items(description, amount)")
    .eq("id", invoiceId)
    .maybeSingle();
  if (!invoice) return NextResponse.json({ error: "Invoice not found" }, { status: 404 });

  const agency = one(invoice.agencies);
  const client = one(invoice.clients);
  const items = invoice.invoice_items ?? [];
  const pdf = invoicePdf({
    agencyName: agency?.name ?? "Agency",
    clientName: client?.company_name ?? "Client",
    invoiceNumber: invoice.invoice_number,
    issueDate: invoice.issue_date ?? "",
    dueDate: invoice.due_date ?? "",
    lines: items.map((item) => ({ description: item.description, amount: gbp(item.amount) })),
    net: gbp(invoice.subtotal),
    vat: gbp(invoice.vat_amount),
    vatPercent: String(agency?.vat_rate ?? ""),
    gross: gbp(invoice.total),
  });

  return new NextResponse(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${invoice.invoice_number}.pdf"`,
    },
  });
}

function gbp(value: number | string) {
  return `GBP ${Number(value).toFixed(2)}`;
}
