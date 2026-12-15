import { describe, expect, it } from "vitest";
import {
  FOOD_HYGIENE_REQUIRED,
  RTW_REQUIRED,
  assignmentDecision,
  documentExpiryState,
  type ComplianceDocument,
} from "./assignment";

const shiftDate = "2026-12-20";

function readyDocs(): ComplianceDocument[] {
  return [
    {
      type: "right_to_work",
      status: "verified",
      checkedOn: "2026-12-01",
      expiresOn: "2027-12-01",
      hasEvidence: true,
    },
    {
      type: "food_hygiene_l2",
      status: "verified",
      checkedOn: null,
      expiresOn: "2027-05-01",
      hasEvidence: true,
    },
  ];
}

const base = {
  workerStatus: "active",
  qualified: true,
  hasConflict: false,
  availability: "covered" as const,
  shiftDate,
};

describe("assignment compliance", () => {
  it("allows a qualified worker with in-date right to work and food hygiene", () => {
    expect(assignmentDecision({ ...base, documents: readyDocs() })).toEqual({
      eligibility: "eligible",
      reason: "Qualified, compliant and available",
    });
  });

  it("blocks a status flag with no right-to-work evidence", () => {
    const documents = readyDocs().map((document) =>
      document.type === "right_to_work" ? { ...document, hasEvidence: false } : document,
    );
    expect(assignmentDecision({ ...base, documents }).reason).toBe(RTW_REQUIRED);
  });

  it("accepts a share-code check with no expiry for an indefinite right to work", () => {
    const documents = readyDocs().map((document) =>
      document.type === "right_to_work" ? { ...document, expiresOn: null } : document,
    );
    expect(assignmentDecision({ ...base, documents }).eligibility).toBe("eligible");
  });

  it("blocks expired Level 2 food hygiene", () => {
    const documents = readyDocs().map((document) =>
      document.type === "food_hygiene_l2" ? { ...document, expiresOn: "2026-12-19" } : document,
    );
    expect(assignmentDecision({ ...base, documents }).reason).toBe(FOOD_HYGIENE_REQUIRED);
  });

  it("blocks overlapping shifts and unqualified workers before availability", () => {
    expect(assignmentDecision({ ...base, documents: readyDocs(), qualified: false }).eligibility).toBe("ineligible");
    expect(assignmentDecision({ ...base, documents: readyDocs(), hasConflict: true }).reason).toContain("overlapping");
  });

  it("blocks a shift that is not covered or is marked unavailable", () => {
    expect(assignmentDecision({ ...base, documents: readyDocs(), availability: "missing" }).reason).toBe(
      "No matching availability has been submitted",
    );
    expect(assignmentDecision({ ...base, documents: readyDocs(), availability: "blocked" }).eligibility).toBe("ineligible");
  });
});

describe("document expiry", () => {
  it("flags certificates inside 30 days and after the expiry date", () => {
    expect(documentExpiryState("2026-12-20", "2026-12-01")).toBe("soon");
    expect(documentExpiryState("2026-11-30", "2026-12-01")).toBe("expired");
    expect(documentExpiryState("2027-06-01", "2026-12-01")).toBe("valid");
  });
});
