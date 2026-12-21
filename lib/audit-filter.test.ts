import { describe, expect, it } from "vitest";
import { auditActionQuery } from "./audit-filter";

describe("audit action filter", () => {
  it("keeps underscores and matches the stored action or the spaced label", () => {
    expect(auditActionQuery("  clock_in  ")).toBe("clock\\_in");
    expect(auditActionQuery("Clock In")).toBe("clock\\_in");
    expect(auditActionQuery("CLOCK_IN")).toBe("clock\\_in");
    expect(auditActionQuery("worker assigned")).toBe("worker\\_assigned");
    expect(auditActionQuery("profile-updated")).toBe("profile\\_updated");
    expect(auditActionQuery("Cancelled")).toBe("cancelled");
  });

  it("escapes LIKE wildcards instead of deleting them", () => {
    expect(auditActionQuery("%clock_in_")).toBe("\\%clock\\_in\\_");
    expect(auditActionQuery("")).toBe("");
  });
});
