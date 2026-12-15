export const TIMESHEET_STATUSES = [
  "draft",
  "worker_submitted",
  "client_approved",
  "client_disputed",
  "admin_approved",
  "rejected",
] as const;

export type TimesheetStatus = (typeof TIMESHEET_STATUSES)[number];
export type TimesheetActor = "client" | "admin";
export type TimesheetDecision = "approve" | "dispute" | "reject";

export const TIMESHEET_LOCKED = "This timesheet is locked";
export const TIMESHEET_CLIENT_BLOCKED = "Clients can approve submitted hours or dispute them before approval";
export const TIMESHEET_DISPUTE_REASON = "A dispute reason is required";
export const TIMESHEET_NEEDS_CLIENT = "Agency lock requires client approval first";
export const TIMESHEET_REVIEW_BLOCKED = "That review is not available for this timesheet";

export function transitionTimesheet(input: {
  status: TimesheetStatus;
  actor: TimesheetActor;
  decision: TimesheetDecision;
  reason?: string | null;
}): { ok: true; status: TimesheetStatus } | { ok: false; error: string } {
  const { status, actor, decision } = input;
  const reason = input.reason?.trim() ?? "";

  if (status === "admin_approved" || status === "rejected") {
    return { ok: false, error: TIMESHEET_LOCKED };
  }

  if (actor === "client") {
    if (decision === "approve" && (status === "worker_submitted" || status === "client_disputed")) {
      return { ok: true, status: "client_approved" };
    }
    if (decision === "dispute" && status === "worker_submitted") {
      if (!reason) return { ok: false, error: TIMESHEET_DISPUTE_REASON };
      return { ok: true, status: "client_disputed" };
    }
    return { ok: false, error: TIMESHEET_CLIENT_BLOCKED };
  }

  if (decision === "approve" && status === "client_approved") {
    return { ok: true, status: "admin_approved" };
  }
  if (decision === "approve") return { ok: false, error: TIMESHEET_NEEDS_CLIENT };
  if (decision === "reject" && status === "client_disputed") return { ok: true, status: "rejected" };
  return { ok: false, error: TIMESHEET_REVIEW_BLOCKED };
}
