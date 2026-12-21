import type { PayrollFormat } from "@/lib/domain/billing";

export function payrollFormatFromQuery(value: string | null | undefined): PayrollFormat {
  return value === "generic" || value === "xero" ? value : "standard";
}

export function payrollFilename(format: PayrollFormat): string {
  return format === "standard" ? "payroll.csv" : `payroll-${format}.csv`;
}
