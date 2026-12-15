import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { RTW_RETENTION } from "./plans";

const sql = readFileSync("supabase/migrations/202612151004_billing_branding_gdpr.sql", "utf8");

describe("stage D migration", () => {
  it("keeps right-to-work evidence and scopes avatars", () => {
    expect(sql).toContain(RTW_RETENTION);
    expect(sql).toContain("storage_avatars_read");
    expect(sql).toContain("storage_avatars_insert");
    expect(sql).toContain("(storage.foldername(name))[2] = (select auth.uid())::text");
  });

  it("gives maintenance and billing sync to the service role only", () => {
    expect(sql).toContain("grant execute on function public.run_scheduled_maintenance() to service_role");
    expect(sql).toContain("grant execute on function public.apply_subscription_state(text, text, text, text, timestamptz, text) to service_role");
    expect(sql).not.toContain("grant execute on function public.run_scheduled_maintenance() to authenticated");
    expect(sql).not.toContain("grant execute on function public.apply_subscription_state(text, text, text, text, timestamptz, text) to authenticated");
  });

  it("matches the published plan limits", () => {
    expect(sql).toContain("when p_plan = 'starter' then 25");
    expect(sql).toContain("when p_plan = 'growth' then 100");
    expect(sql).toContain("when p_plan = 'pro' then 300");
    expect(sql).toContain("when p_plan = 'starter' then 2");
    expect(sql).toContain("when p_plan = 'growth' then 5");
    expect(sql).toContain("when p_plan = 'pro' then 15");
  });
});
