import { describe, expect, it } from "vitest";
import { cronAuthorized } from "./cron";

describe("cron authorisation", () => {
  const secret = "cron-secret-value";

  it("accepts only the bearer secret", () => {
    expect(cronAuthorized(`Bearer ${secret}`, secret)).toBe(true);
    expect(cronAuthorized("Bearer wrong-secret-value", secret)).toBe(false);
    expect(cronAuthorized(null, secret)).toBe(false);
    expect(cronAuthorized(`Bearer ${secret}`, "short")).toBe(false);
  });
});
