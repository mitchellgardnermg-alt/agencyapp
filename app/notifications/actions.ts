"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/session";

const ROLES = ["owner", "admin", "scheduler", "finance", "worker", "client"] as const;

export async function markNotificationsRead(formData: FormData) {
  const session = await requireRole(ROLES);
  const requested = String(formData.get("next") ?? "");
  const next = ["/agency/notifications", "/employee/notifications", "/client/notifications"].includes(requested)
    ? requested
    : "/agency/notifications";
  const id = Number(formData.get("id"));
  let query = session.supabase.from("notifications").update({ read_at: new Date().toISOString() }).eq("user_id", session.user.id).is("read_at", null);
  if (id) query = query.eq("id", id);
  await query;
  revalidatePath("/", "layout");
  redirect(next);
}
