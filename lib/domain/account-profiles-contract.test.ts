import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync("supabase/migrations/20261221223031_account_profiles.sql", "utf8");

describe("account profile migration", () => {
  it("lets each account edit only its own profile and writes an audit row", () => {
    expect(sql).toContain("raise exception 'Worker access required'");
    expect(sql).toContain("raise exception 'Client account required'");
    expect(sql).toContain("raise exception 'Agency access required'");
    expect(sql).toContain("'profile_updated'");
    expect(sql).toContain("profiles_staff_worker_select");
    expect(sql).toContain("storage_avatars_delete");
    expect(sql).toContain("(storage.foldername(name))[2] = (select auth.uid())::text");
    expect(sql).toContain("drop function if exists public.update_own_worker_profile(text, text, text, text, text, text, text)");
    expect(sql).toContain("drop function if exists public.update_own_client_profile(text, text, text)");
    expect(sql).toContain("p_emergency_relationship text default '__keep__'");
    expect(sql).toContain("p_date_of_birth text default '__keep__'");
    expect(sql).toContain("p_company text default '__keep__'");
    expect(sql).toContain("p_billing_postcode text default '__keep__'");
    expect(sql).toContain("next_dob := worker.date_of_birth");
    expect(sql).toContain("next_company := client.company_name");
  });

  it("adds qualification documents without exposing private worker fields to clients", () => {
    expect(sql).toContain("'personal_licence'");
    expect(sql).toContain("'allergen_awareness'");
    expect(sql).toContain("'first_aid'");
    expect(sql).toContain("private.keep_right_to_work");
    const clientView = sql.slice(sql.indexOf("create or replace function public.get_client_bookings()"));
    expect(clientView).toContain("'photoPath', p.avatar_path");
    expect(clientView).toContain("'qualifications'");
    expect(clientView).not.toContain("pay_rate");
    expect(clientView).not.toContain("w.address");
    expect(clientView).not.toContain("storage_path");
    expect(clientView).not.toContain("share_code");
  });

  it("still refuses to delete recent right-to-work evidence when a worker is anonymised", () => {
    expect(sql).not.toContain("drop trigger worker_documents_keep_rtw");
    expect(sql).not.toContain("create or replace function private.keep_right_to_work");
    expect(sql).toContain("date_of_birth = null");
    expect(sql).toContain("Right-to-work evidence with a check date is required");
  });
});