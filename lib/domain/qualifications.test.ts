import { describe, expect, it } from "vitest";
import { documentLabel, expiryRequirement, latestByType, qualificationTypes } from "./qualifications";

describe("worker qualifications", () => {
  it("reuses the compliance document types a hospitality agency already checks", () => {
    expect(qualificationTypes.map((item) => item.type)).toEqual([
      "food_hygiene_l2",
      "personal_licence",
      "allergen_awareness",
      "first_aid",
    ]);
    expect(documentLabel("food_hygiene_l2")).toBe("Food hygiene Level 2");
    expect(documentLabel("personal_licence")).toBe("Personal licence");
    expect(documentLabel("right_to_work")).toBe("Right to work");
    expect(documentLabel("unknown")).toBe("Document");
  });

  it("requires an expiry date only where the certificate expires", () => {
    expect(expiryRequirement("food_hygiene_l2")).toBe("required");
    expect(expiryRequirement("personal_licence")).toBe("required");
    expect(expiryRequirement("first_aid")).toBe("required");
    expect(expiryRequirement("allergen_awareness")).toBe("optional");
    expect(expiryRequirement("right_to_work")).toBe("optional");
  });

  it("keeps the newest certificate of each type", () => {
    const latest = latestByType([
      { type: "first_aid", status: "verified", expiresOn: "2027-01-01" },
      { type: "first_aid", status: "rejected", expiresOn: "2026-01-01" },
      { type: "personal_licence", status: "pending", expiresOn: "2028-06-01" },
    ]);
    expect(latest).toEqual([
      { type: "first_aid", status: "verified", expiresOn: "2027-01-01" },
      { type: "personal_licence", status: "pending", expiresOn: "2028-06-01" },
    ]);
  });
});
