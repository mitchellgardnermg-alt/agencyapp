import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { payrollCsv } from "./billing";
import { payrollFilename, payrollFormatFromQuery } from "./payroll-format";

const route = readFileSync("app/api/payroll/route.ts", "utf8");

describe("payroll download formats", () => {
  it("keeps generic and Xero as their own formats", () => {
    expect(payrollFormatFromQuery("generic")).toBe("generic");
    expect(payrollFormatFromQuery("xero")).toBe("xero");
    expect(payrollFormatFromQuery("standard")).toBe("standard");
    expect(payrollFormatFromQuery(null)).toBe("standard");
    expect(payrollFilename("generic")).toBe("payroll-generic.csv");
    expect(payrollFilename("xero")).toBe("payroll-xero.csv");
  });

  it("passes the requested format into the CSV builder", () => {
    expect(route).toContain("payrollFormatFromQuery");
    expect(route).toContain("payrollCsv(");
    expect(route).toMatch(/payrollCsv\([\s\S]*format\)/);
    const line = {
      status: "admin_approved",
      employeeNumber: "SP-2001",
      workerName: "Sam Worker",
      client: "River Kitchen",
      startsAt: "2026-12-15T09:00:00Z",
      payableMinutes: 450,
      payRate: 14,
    };
    expect(payrollCsv([line], payrollFormatFromQuery("generic")).startsWith("date,employee_number,employee_name")).toBe(true);
    expect(payrollCsv([line], payrollFormatFromQuery("xero")).startsWith("ContactName,Description")).toBe(true);
  });
});
