import { NextResponse } from "next/server";
import { formatDate } from "@/lib/format";
import { must } from "@/lib/errors";
import { invoicePdf } from "@/lib/invoices/pdf";
import { one } from "@/lib/rows";
import { createClient } from "@/lib/supabase/server";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const invoiceId = Number(id);
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });

  const { data: invoice } = await must(supabase
    .from("invoices")
    .select("id, invoice_number, status, issue_date, due_date, subtotal, vat_amount, total, agencies(name, display_name, vat_rate, address, vat_number), clients(company_name), invoice_items(description, quantity, unit_price, amount)")
    .eq("id", invoiceId)
    .maybeSingle());
  if (!invoice) return NextResponse.json({ error: "Invoice not found" }, { status: 404 });

  if (invoice.status === "draft") {
    const { data: membership } = await must(supabase.from("agency_memberships").select("role").eq("user_id", user.id).eq("status", "active").limit(1).maybeSingle());
    if (membership?.role === "client") return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
  }

  const agency = one(invoice.agencies);
  const client = one(invoice.clients);
  const items = invoice.invoice_items ?? [];
  const pdf = invoicePdf({
    agencyName: agency?.display_name || agency?.name || "Agency",
    agencyAddress: agency?.address,
    vatNumber: agency?.vat_number,
    clientName: client?.company_name ?? "Client",
    invoiceNumber: invoice.invoice_number,
    issueDate: formatDate(invoice.issue_date),
    dueDate: formatDate(invoice.due_date),
    lines: items.map((item) => ({
      description: item.description,
      amount: gbp(item.amount),
      detail: item.quantity != null && item.unit_price != null ? `${Number(item.quantity).toFixed(2)} h x ${gbp(item.unit_price)}` : undefined,
    })),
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
