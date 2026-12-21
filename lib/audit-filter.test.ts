import { describe, expect, it } from "vitest";
import { auditActionFilter } from "./audit-filter";

describe("audit action filter", () => {
  it("trims the action and strips LIKE wildcards so Cancelled can match cancelled", () => {
    expect(auditActionFilter("  Cancelled  ")).toBe("Cancelled");
    expect(auditActionFilter("%cancelled_")).toBe("cancelled");
  });
});
