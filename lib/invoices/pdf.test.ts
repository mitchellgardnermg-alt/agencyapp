import { describe, expect, it } from "vitest";
import { invoicePdf } from "./pdf";

describe("invoice PDF", () => {
  it("includes the invoice number, VAT and total", () => {
    const bytes = invoicePdf({
      agencyName: "Harbour Hospitality",
      clientName: "River Kitchen",
      invoiceNumber: "INV-00001",
      issueDate: "2026-12-15",
      dueDate: "2026-12-29",
      lines: [{ description: "Sam Worker 15 Dec", amount: "GBP 138.75" }],
      net: "GBP 138.75",
      vat: "GBP 27.75",
      vatPercent: "20",
      gross: "GBP 166.50",
    });
    const text = new TextDecoder().decode(bytes);
    expect(text.startsWith("%PDF-1.4")).toBe(true);
    expect(text).toContain("INV-00001");
    expect(text).toContain("VAT 20%");
    expect(text).toContain("GBP 166.50");
  });
});
