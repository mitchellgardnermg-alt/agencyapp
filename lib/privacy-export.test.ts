import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("privacy export", () => {
  const source = readFileSync("app/api/privacy/export/route.ts", "utf8");

  it("does not insert a request when the export is only loaded", () => {
    const getHandler = source.split("export async function GET")[1]?.split("export async function POST")[0] ?? "";
    expect(getHandler).not.toContain(".insert(");
    expect(source).toContain("export async function POST");
    expect(source).toContain('kind: "export"');
  });
});
