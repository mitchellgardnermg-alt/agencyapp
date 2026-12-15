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
});
