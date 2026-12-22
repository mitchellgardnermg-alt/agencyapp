import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return path.endsWith(".ts") || path.endsWith(".tsx") ? [path] : [];
  });
}

const creatorSources = sourceFiles("app/creator").map((path) => readFileSync(path, "utf8"));
const preview = readFileSync("lib/platform/preview.ts", "utf8");
const allowlist = readFileSync("lib/platform/creator.ts", "utf8");
const testActions = readFileSync("app/creator/actions.ts", "utf8");
const agencyLayout = readFileSync("app/agency/layout.tsx", "utf8");

describe("creator view authorisation", () => {
  it("decides creator access from the server email list, not a role a user can set", () => {
    expect(allowlist).toContain("process.env.PLATFORM_ADMIN_EMAILS");
    expect(allowlist).not.toContain("membership");
    expect(allowlist).not.toContain("service_role");
    expect(agencyLayout).toContain('creatorHref={isPlatformAdmin(session.user.email) ? "/creator" : undefined}');
    expect(agencyLayout).not.toContain("creatorHref=\"/creator\"");
  });

  it("checks the allowlist before any creator screen loads", () => {
    for (const source of creatorSources) {
      expect(source).toMatch(/requireCreator|openWorkerFrame|openClientFrame/);
    }
    expect(preview).toContain("if (!isPlatformAdmin(session.user.email)) redirect(homeForRole(session.membership?.role))");
    const loaders = preview.split(/^export (async function|const) /m).slice(1);
    for (let index = 1; index < loaders.length; index += 2) {
      const body = loaders[index] ?? "";
      if (!body.includes("createServiceClient") && !body.includes("service()")) continue;
      expect(body).toContain("requireCreator");
    }
  });

  it("enters the normal portal instead of bypassing feature authorisation", () => {
    const joined = creatorSources.join("\n");
    for (const forbidden of [
      "ClockPanel",
      "respondToOffer",
      "reviewTimesheet(",
      "requestErasure",
      "DocumentForm",
      "saveAvailability",
      "clock_shift",
      "get_my_shift_offers",
      "expire_and_cascade_offers",
      "@/app/employee/actions",
      "@/app/agency/actions",
    ]) {
      expect(joined).not.toContain(forbidden);
    }
    expect(preview).not.toContain(".rpc(");
    expect(preview).not.toContain(".update(");
    expect(preview).not.toContain(".delete(");
    expect(preview).toContain('.from("audit_logs").insert(');
    expect(preview).not.toContain("share_code");
    expect(preview).not.toContain("storage_path");
    expect(testActions).toContain("isCreatorTestAccount");
    expect(testActions).toContain('type: "magiclink"');
    expect(testActions).toContain("verifyOtp");
    expect(testActions).toContain("creatorTestSessionForUser");
    expect(testActions).toContain('.eq("role", "worker")');
    expect(testActions).toContain('.eq("role", "client")');
    expect(testActions).not.toContain(".update(");
    expect(testActions).not.toContain(".delete(");
  });
});
