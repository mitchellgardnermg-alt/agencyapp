import { describe, expect, it } from "vitest";
import { homeForRole, pathAllowedForRole, safeNextPath } from "./paths";

describe("return paths", () => {
  it("keeps a same-site path and drops off-site targets", () => {
    expect(safeNextPath("/employee/profile?tab=docs")).toBe("/employee/profile?tab=docs");
    expect(safeNextPath("https://evil.example/steal")).toBe("/agency/dashboard");
    expect(safeNextPath("//evil.example")).toBe("/agency/dashboard");
  });

  it("sends each role to its own portal", () => {
    expect(homeForRole("worker")).toBe("/employee/dashboard");
    expect(homeForRole("client")).toBe("/client/dashboard");
    expect(homeForRole("scheduler")).toBe("/agency/dashboard");
    expect(homeForRole(null)).toBe("/onboarding");
  });

  it("refuses a worker the agency portal even if that was the requested return path", () => {
    expect(pathAllowedForRole("/agency/finance", "worker")).toBe(false);
    expect(pathAllowedForRole("/employee/earnings", "worker")).toBe(true);
    expect(pathAllowedForRole("/app", "worker")).toBe(true);
    expect(pathAllowedForRole("/privacy", "client")).toBe(true);
    expect(pathAllowedForRole("/creator/worker/4", "owner")).toBe(true);
    expect(pathAllowedForRole("/creator", "worker")).toBe(true);
    expect(pathAllowedForRole("/client/timesheets", "client")).toBe(true);
  });
});
