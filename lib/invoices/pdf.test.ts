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

  it("keeps a middle dot as a hyphen and prints hours times rate", () => {
    const bytes = invoicePdf({
      agencyName: "Harbour Hospitality",
      agencyAddress: "1 Quay Street, London",
      vatNumber: "GB123456789",
      clientName: "River Kitchen",
      invoiceNumber: "INV-00002",
      issueDate: "16 Dec 2026",
      dueDate: "30 Dec 2026",
      lines: [{ description: "Test Worker · 2026-12-16 17:20", amount: "GBP 46.25", detail: "2.50 h x GBP 18.50" }],
      net: "GBP 46.25",
      vat: "GBP 9.25",
      vatPercent: "20",
      gross: "GBP 55.50",
    });
    const text = new TextDecoder().decode(bytes);
    expect(text).toContain("Test Worker - 2026-12-16 17:20");
    expect(text).not.toContain("?");
    expect(text).toContain("2.50 h x GBP 18.50");
    expect(text).toContain("1 Quay Street, London");
    expect(text).toContain("VAT number GB123456789");
  });
});
