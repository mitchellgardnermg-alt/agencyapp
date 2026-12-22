import { describe, expect, it } from "vitest";
import { isCreatorTestAccount, isPlatformAdmin, platformAdminEmails, positiveId } from "./creator";

const MITCHELL = "mitchellgardnermg@gmail.com";

describe("platform admin allowlist", () => {
  it("matches one exact email, ignoring case and spaces", () => {
    expect(isPlatformAdmin("MitchellGardnerMG@Gmail.com", `  ${MITCHELL}  `)).toBe(true);
    expect(platformAdminEmails(`${MITCHELL}, second@example.com`).size).toBe(2);
  });

  it("refuses everyone when the list is empty or missing", () => {
    expect(isPlatformAdmin(MITCHELL, "")).toBe(false);
    expect(isPlatformAdmin(MITCHELL, undefined)).toBe(false);
    expect(isPlatformAdmin(null, MITCHELL)).toBe(false);
    expect(isPlatformAdmin("", MITCHELL)).toBe(false);
  });

  it("does not treat a lookalike address as the listed one", () => {
    expect(isPlatformAdmin(`not${MITCHELL}`, MITCHELL)).toBe(false);
    expect(isPlatformAdmin(`${MITCHELL}.extra`, MITCHELL)).toBe(false);
    expect(isPlatformAdmin("other@example.com", MITCHELL)).toBe(false);
    expect(isPlatformAdmin(MITCHELL, "other@example.com")).toBe(false);
    expect(isPlatformAdmin("user@example.com", "user@example.com.evil")).toBe(false);
    expect(isPlatformAdmin("owner@agency.test", "owner,admin,scheduler")).toBe(false);
    expect(isPlatformAdmin("someone@gmail.com", "*@gmail.com")).toBe(false);
    expect(isPlatformAdmin(MITCHELL, `${MITCHELL.slice(0, 12)},${MITCHELL}`)).toBe(true);
  });

  it("only accepts a whole positive id from the route", () => {
    expect(positiveId("12")).toBe(12);
    expect(positiveId("0")).toBeNull();
    expect(positiveId("01")).toBeNull();
    expect(positiveId("-3")).toBeNull();
    expect(positiveId("1.5")).toBeNull();
    expect(positiveId("1e2")).toBeNull();
    expect(positiveId("12/../1")).toBeNull();
  });

  it("recognises explicit test identities without matching ordinary accounts", () => {
    expect(isCreatorTestAccount("mitchellgardnermg+worker@gmail.com")).toBe(true);
    expect(isCreatorTestAccount("mitchellgardnermg+client@gmail.com")).toBe(true);
    expect(isCreatorTestAccount("worker@shiftpilot.test")).toBe(true);
    expect(isCreatorTestAccount("real-client@example.com")).toBe(false);
    expect(isCreatorTestAccount("worker@gmail.com")).toBe(false);
    expect(isCreatorTestAccount(null)).toBe(false);
  });
});
