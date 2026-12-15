import { describe, expect, it } from "vitest";
import { TIMESHEET_LOCKED, TIMESHEET_NEEDS_CLIENT, transitionTimesheet } from "./timesheet";

describe("timesheet state machine", () => {
  it("requires client approval before an agency can lock pay", () => {
    expect(transitionTimesheet({ status: "worker_submitted", actor: "admin", decision: "approve" })).toEqual({
      ok: false,
      error: TIMESHEET_NEEDS_CLIENT,
    });
    expect(transitionTimesheet({ status: "worker_submitted", actor: "client", decision: "approve" })).toEqual({
      ok: true,
      status: "client_approved",
    });
    expect(transitionTimesheet({ status: "client_approved", actor: "admin", decision: "approve" })).toEqual({
      ok: true,
      status: "admin_approved",
    });
  });

  it("does not move a locked timesheet backwards", () => {
    expect(
      transitionTimesheet({ status: "admin_approved", actor: "client", decision: "dispute", reason: "Wrong hours" }),
    ).toEqual({ ok: false, error: TIMESHEET_LOCKED });
    expect(transitionTimesheet({ status: "client_approved", actor: "client", decision: "dispute", reason: "Changed my mind" })).toEqual({
      ok: false,
      error: "Clients can approve submitted hours or dispute them before approval",
    });
  });

  it("lets a client dispute submitted hours and later approve them", () => {
    expect(transitionTimesheet({ status: "worker_submitted", actor: "client", decision: "dispute", reason: "" })).toEqual({
      ok: false,
      error: "A dispute reason is required",
    });
    expect(
      transitionTimesheet({ status: "worker_submitted", actor: "client", decision: "dispute", reason: "Left early" }),
    ).toEqual({ ok: true, status: "client_disputed" });
    expect(transitionTimesheet({ status: "client_disputed", actor: "client", decision: "approve" })).toEqual({
      ok: true,
      status: "client_approved",
    });
  });

  it("lets the agency reject a dispute without locking it for payroll", () => {
    expect(transitionTimesheet({ status: "client_disputed", actor: "admin", decision: "approve" })).toEqual({
      ok: false,
      error: TIMESHEET_NEEDS_CLIENT,
    });
    expect(transitionTimesheet({ status: "client_disputed", actor: "admin", decision: "reject" })).toEqual({
      ok: true,
      status: "rejected",
    });
  });
});
