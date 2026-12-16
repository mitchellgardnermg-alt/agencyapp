export type InvoicePdf = {
  agencyName: string;
  agencyAddress?: string | null;
  vatNumber?: string | null;
  clientName: string;
  invoiceNumber: string;
  issueDate: string;
  dueDate: string;
  lines: { description: string; amount: string; detail?: string }[];
  net: string;
  vat: string;
  vatPercent: string;
  gross: string;
};

export function invoicePdf(document: InvoicePdf): Uint8Array {
  const rows = [
    document.agencyName,
    ...(document.agencyAddress ? [document.agencyAddress] : []),
    ...(document.vatNumber ? [`VAT number ${document.vatNumber}`] : []),
    `Invoice ${document.invoiceNumber}`,
    `Bill to ${document.clientName}`,
    `Issued ${document.issueDate}  Due ${document.dueDate}`,
    "",
    ...document.lines.flatMap((line) => [`${line.description}    ${line.amount}`, ...(line.detail ? [line.detail] : [])]),
    "",
    `Net ${document.net}`,
    `VAT ${document.vatPercent}% ${document.vat}`,
    `Total due ${document.gross}`,
  ];
  let y = 790;
  const commands = ["BT", "/F1 11 Tf"];
  for (const row of rows) {
    commands.push(`1 0 0 1 48 ${y} Tm (${pdfText(row)}) Tj`);
    y -= 16;
  }
  commands.push("ET");
  const stream = commands.join("\n");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let body = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(body.length);
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n`;
  body += "0000000000 65535 f \n";
  for (const offset of offsets.slice(1)) body += `${String(offset).padStart(10, "0")} 00000 n \n`;
  body += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new TextEncoder().encode(body);
}

function pdfText(value: string): string {
  return value
    .replaceAll("·", "-")
    .replaceAll("–", "-")
    .replaceAll("—", "-")
    .replaceAll("×", "x")
    .replace(/[^\x20-\x7e]/g, "?")
    .replaceAll("\\", "\\\\")
    .replaceAll("(", "\\(")
    .replaceAll(")", "\\)");
}
