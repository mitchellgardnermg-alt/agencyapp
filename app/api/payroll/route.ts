import { NextResponse } from "next/server";
import { payrollCsv, type PayrollFormat } from "@/lib/domain/billing";
import { one } from "@/lib/rows";
import { createClient } from "@/lib/supabase/server";
import { friendlyError } from "@/lib/errors";

export async function GET(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const { data: membership } = await supabase.from("agency_memberships").select("role").eq("user_id", user.id).eq("status", "active").limit(1).maybeSingle();
  if (!membership || !["owner", "admin", "finance"].includes(membership.role)) {
    return NextResponse.json({ error: "Finance access required" }, { status: 403 });
  }

  const { data, error } = await supabase
    .from("timesheets")
    .select("status, payable_minutes, pay_rate, workers(display_name, employee_number), clients(company_name), bookings(starts_at)")
    .eq("status", "admin_approved")
    .order("id");
  if (error) return NextResponse.json({ error: friendlyError(error) }, { status: 400 });

  const requested = new URL(request.url).searchParams.get("format");
  const format: PayrollFormat = requested === "generic" || requested === "xero" ? requested : "standard";
  const filename = format === "standard" ? "payroll.csv" : `payroll-${format}.csv`;
  const csv = payrollCsv((data ?? []).map((row) => ({
    status: row.status,
    employeeNumber: one(row.workers)?.employee_number ?? "",
    workerName: one(row.workers)?.display_name ?? "",
    client: one(row.clients)?.company_name ?? "",
    startsAt: one(row.bookings)?.starts_at ?? "",
    payableMinutes: row.payable_minutes,
    payRate: Number(row.pay_rate),
  })));

  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}
