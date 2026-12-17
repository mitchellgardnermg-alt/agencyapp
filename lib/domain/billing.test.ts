import { describe, expect, it } from "vitest";
import { UNLOCKED_TIMESHEET, invoiceTotals, payrollCsv } from "./billing";

describe("invoices and payroll", () => {
  it("adds VAT to locked chargeable hours", () => {
    expect(invoiceTotals([{ status: "admin_approved", payableMinutes: 450, chargeRate: 18.5 }], 20)).toEqual({
      netPence: 13875,
      vatPence: 2775,
      grossPence: 16650,
    });
  });

  it("refuses to bill or export hours that are not locked", () => {
    const open = { status: "worker_submitted", payableMinutes: 450, chargeRate: 18.5 };
    expect(() => invoiceTotals([open], 20)).toThrow(UNLOCKED_TIMESHEET);
    expect(() =>
      payrollCsv([
        {
          status: "client_approved",
          employeeNumber: "SP-1",
          workerName: "Sam",
          client: "River",
          startsAt: "2026-12-15T09:00:00Z",
          payableMinutes: 450,
          payRate: 14,
        },
      ]),
    ).toThrow(UNLOCKED_TIMESHEET);
  });

  it("exports locked pay with quoted names", () => {
    const csv = payrollCsv([
      {
        status: "admin_approved",
        employeeNumber: "SP-2001",
        workerName: "Sam, Worker",
        client: "River Kitchen",
        startsAt: "2026-12-15T09:00:00Z",
        payableMinutes: 450,
        payRate: 14,
      },
    ]);
    expect(csv).toContain("\"Sam, Worker\"");
    expect(csv).toContain("105.00");
  });

  it("exports a generic payroll file and a Xero-style file", () => {
    const line = {
      status: "admin_approved",
      employeeNumber: "SP-2001",
      workerName: "Sam, Worker",
      client: "River Kitchen",
      startsAt: "2026-12-15T09:00:00Z",
      payableMinutes: 450,
      payRate: 14,
    };
    expect(payrollCsv([line], "generic")).toContain("date,employee_number,employee_name,hours,rate_gbp,amount_gbp");
    expect(payrollCsv([line], "generic")).toContain("7.50,14.00,105.00");
    expect(payrollCsv([line], "xero")).toContain("ContactName,Description,Quantity,UnitAmount,AccountCode,TaxType");
    expect(payrollCsv([line], "xero")).toContain("Shift pay 2026-12-15");
    expect(payrollCsv([line], "xero")).toContain("477,No VAT");
  });
});
