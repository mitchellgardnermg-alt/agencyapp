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

export function payrollCsv(lines: PayrollLine[]): string {
  if (lines.some((line) => line.status !== "admin_approved")) throw new Error(UNLOCKED_TIMESHEET);
  const header = "employee_number,worker_name,client,shift_start,payable_minutes,hourly_pay,pay_gbp";
  const rows = lines.map((line) =>
    [
      csvCell(line.employeeNumber),
      csvCell(line.workerName),
      csvCell(line.client),
      csvCell(line.startsAt),
      String(Math.floor(line.payableMinutes)),
      line.payRate.toFixed(2),
      (linePence(line.payableMinutes, line.payRate) / 100).toFixed(2),
    ].join(","),
  );
  return [header, ...rows].join("\n") + (rows.length ? "\n" : "");
}

function csvCell(value: string): string {
  if (/[",\n]/.test(value)) return `"${value.replaceAll("\"", "\"\"")}"`;
  return value;
}
