import { linePence, vatPence } from "@/lib/domain/money";

export const UNLOCKED_TIMESHEET = "Payroll and invoices only include locked timesheets";

export type InvoiceLine = {
  status: string;
  payableMinutes: number;
  chargeRate: number;
};

export function invoiceTotals(lines: InvoiceLine[], vatPercent: number) {
  if (lines.length === 0) throw new Error("No locked timesheets are waiting to be invoiced");
  if (lines.some((line) => line.status !== "admin_approved")) throw new Error(UNLOCKED_TIMESHEET);
  const netPence = lines.reduce((sum, line) => sum + linePence(line.payableMinutes, line.chargeRate), 0);
  const tax = vatPence(netPence, vatPercent);
  return { netPence, vatPence: tax, grossPence: netPence + tax };
}

export type PayrollLine = {
  status: string;
  employeeNumber: string;
  workerName: string;
  client: string;
  startsAt: string;
  payableMinutes: number;
  payRate: number;
};

export type PayrollFormat = "standard" | "generic" | "xero";

export function payrollCsv(lines: PayrollLine[], format: PayrollFormat = "standard"): string {
  if (lines.some((line) => line.status !== "admin_approved")) throw new Error(UNLOCKED_TIMESHEET);
  const rows = lines.map((line) => payrollRow(line, format));
  const header = {
    standard: "employee_number,worker_name,client,shift_start,payable_minutes,hourly_pay,pay_gbp",
    generic: "date,employee_number,employee_name,hours,rate_gbp,amount_gbp",
    xero: "ContactName,Description,Quantity,UnitAmount,AccountCode,TaxType",
  }[format];
  return [header, ...rows].join("\n") + (rows.length ? "\n" : "");
}

function payrollRow(line: PayrollLine, format: PayrollFormat): string {
  const amount = (linePence(line.payableMinutes, line.payRate) / 100).toFixed(2);
  const hours = (Math.floor(line.payableMinutes) / 60).toFixed(2);
  const date = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/London",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(line.startsAt));
  if (format === "generic") {
    return [csvCell(date), csvCell(line.employeeNumber), csvCell(line.workerName), hours, line.payRate.toFixed(2), amount].join(",");
  }
  if (format === "xero") {
    return [csvCell(line.workerName), csvCell(`Shift pay ${date}`), hours, line.payRate.toFixed(2), "477", "No VAT"].join(",");
  }
  return [
    csvCell(line.employeeNumber),
    csvCell(line.workerName),
    csvCell(line.client),
    csvCell(line.startsAt),
    String(Math.floor(line.payableMinutes)),
    line.payRate.toFixed(2),
    amount,
  ].join(",");
}

function csvCell(value: string): string {
  if (/[",\n]/.test(value)) return `"${value.replaceAll("\"", "\"\"")}"`;
  return value;
}
