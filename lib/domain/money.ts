/** Payable time and sterling rounding. Amounts are integer pence. */

export function deductedBreakMinutes(recordedBreak: number, scheduledBreak: number): number {
  const recorded = normaliseMinutes(recordedBreak);
  const scheduled = normaliseMinutes(scheduledBreak);
  return Math.max(recorded, scheduled);
}

export function payableMinutes(workedMinutes: number, breakMinutes: number): number {
  return Math.max(0, normaliseMinutes(workedMinutes) - normaliseMinutes(breakMinutes));
}

export function linePence(minutes: number, hourlyPounds: number): number {
  if (!Number.isFinite(hourlyPounds) || hourlyPounds < 0) {
    throw new Error("Hourly rate must be zero or more");
  }
  const ratePence = Math.round(hourlyPounds * 100);
  return Math.round((normaliseMinutes(minutes) * ratePence) / 60);
}

export function vatPence(netPence: number, vatPercent: number): number {
  if (!Number.isFinite(netPence) || netPence < 0) throw new Error("Net amount must be zero or more");
  if (!Number.isFinite(vatPercent) || vatPercent < 0 || vatPercent > 100) {
    throw new Error("VAT percent must be between 0 and 100");
  }
  const basisPoints = Math.round(vatPercent * 100);
  return Math.round((Math.round(netPence) * basisPoints) / 10000);
}

export function resolvePayRate(workerRoleRate: number | null | undefined, bookingRate: number): number {
  if (workerRoleRate != null && Number.isFinite(workerRoleRate) && workerRoleRate >= 0) return workerRoleRate;
  if (!Number.isFinite(bookingRate) || bookingRate < 0) throw new Error("Booking pay rate is missing");
  return bookingRate;
}

function normaliseMinutes(value: number): number {
  if (!Number.isFinite(value) || value < 0) return 0;
  return Math.floor(value);
}
