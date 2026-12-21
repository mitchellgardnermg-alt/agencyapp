export type ComplianceDocument = {
  type: "right_to_work" | "food_hygiene_l2" | "personal_licence" | "allergen_awareness" | "first_aid" | "other";
  status: "pending" | "verified" | "rejected" | "expired";
  expiresOn: string | null;
  checkedOn: string | null;
  hasEvidence: boolean;
};

export const RTW_REQUIRED = "Right-to-work evidence with a check date is required";
export const FOOD_HYGIENE_REQUIRED = "Level 2 food hygiene certificate must be verified and in date";
export const WORKER_INACTIVE = "Worker account is not active";
export const ROLE_REQUIRED = "Worker is not qualified for this job role";
export const SHIFT_CONFLICT = "Worker has an overlapping assigned shift";
export const AVAILABILITY_WARNING = "No matching availability has been submitted";
export const WORKER_UNAVAILABLE = "Worker is unavailable for this shift";
export const ASSIGNMENT_READY = "Qualified, compliant and available";

export type Eligibility = "eligible" | "warning" | "ineligible";
export type Availability = "covered" | "missing" | "blocked";

export function assignmentDecision(input: {
  workerStatus: string;
  qualified: boolean;
  hasConflict: boolean;
  availability: Availability;
  documents: ComplianceDocument[];
  shiftDate: string;
}): { eligibility: Eligibility; reason: string } {
  if (input.workerStatus !== "active") return { eligibility: "ineligible", reason: WORKER_INACTIVE };
  if (!hasCurrentRightToWork(input.documents, input.shiftDate)) {
    return { eligibility: "ineligible", reason: RTW_REQUIRED };
  }
  if (!hasCurrentFoodHygiene(input.documents, input.shiftDate)) {
    return { eligibility: "ineligible", reason: FOOD_HYGIENE_REQUIRED };
  }
  if (!input.qualified) return { eligibility: "ineligible", reason: ROLE_REQUIRED };
  if (input.hasConflict) return { eligibility: "ineligible", reason: SHIFT_CONFLICT };
  if (input.availability === "blocked") return { eligibility: "ineligible", reason: WORKER_UNAVAILABLE };
  if (input.availability === "missing") return { eligibility: "ineligible", reason: AVAILABILITY_WARNING };
  return { eligibility: "eligible", reason: ASSIGNMENT_READY };
}

export function hasCurrentRightToWork(documents: ComplianceDocument[], shiftDate: string): boolean {
  return documents.some(
    (document) =>
      document.type === "right_to_work" &&
      document.status === "verified" &&
      document.hasEvidence &&
      Boolean(document.checkedOn) &&
      document.checkedOn! <= shiftDate &&
      (document.expiresOn == null || document.expiresOn >= shiftDate),
  );
}

export function hasCurrentFoodHygiene(documents: ComplianceDocument[], shiftDate: string): boolean {
  return documents.some(
    (document) =>
      document.type === "food_hygiene_l2" &&
      document.status === "verified" &&
      document.hasEvidence &&
      Boolean(document.expiresOn) &&
      document.expiresOn! >= shiftDate,
  );
}

export function documentExpiryState(expiresOn: string | null, today: string): "none" | "valid" | "soon" | "expired" {
  if (!expiresOn) return "none";
  if (expiresOn < today) return "expired";
  const expiry = Date.parse(`${expiresOn}T00:00:00Z`);
  const start = Date.parse(`${today}T00:00:00Z`);
  const days = Math.round((expiry - start) / 86400000);
  if (days <= 30) return "soon";
  return "valid";
}
