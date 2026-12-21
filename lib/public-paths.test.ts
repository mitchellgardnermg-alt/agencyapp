import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isPublicInstallPath } from "./public-paths";

const proxy = readFileSync("lib/supabase/proxy.ts", "utf8");

describe("install files", () => {
  it("treats the manifest and service worker as public", () => {
    expect(isPublicInstallPath("/manifest.webmanifest")).toBe(true);
    expect(isPublicInstallPath("/sw.js")).toBe(true);
    expect(isPublicInstallPath("/agency/dashboard")).toBe(false);
    expect(proxy).toContain("isPublicInstallPath");
  });
});
