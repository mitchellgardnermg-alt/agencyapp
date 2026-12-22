"use server";

import { redirect } from "next/navigation";
import { isCreatorTestAccount, isPlatformAdmin, positiveId } from "@/lib/platform/creator";
import { requireCreator } from "@/lib/platform/preview";
import {
  clearCreatorTestSession,
  creatorTestSessionForUser,
  setCreatorTestSession,
} from "@/lib/platform/test-session";
import { createServiceClient } from "@/lib/supabase/service";
import { createClient } from "@/lib/supabase/server";

type TestTarget = { userId: string; email: string; role: "worker" | "client"; home: string; agencyId: number };

function creatorError(message: string): never {
  redirect(`/creator?error=${encodeURIComponent(message)}`);
}

async function resolveTarget(kind: string, rawId: string): Promise<TestTarget | null> {
  const id = positiveId(rawId);
  if (!id || !["worker", "client"].includes(kind)) return null;
  const admin = createServiceClient();
  if (kind === "worker") {
    const { data: worker } = await admin.from("workers").select("id, agency_id, profile_id, email").eq("id", id).maybeSingle();
    if (!worker?.profile_id || !isCreatorTestAccount(worker.email)) return null;
    const { data: membership } = await admin.from("agency_memberships")
      .select("user_id, role").eq("agency_id", worker.agency_id).eq("user_id", worker.profile_id).eq("role", "worker").eq("status", "active").maybeSingle();
    if (!membership) return null;
    return { userId: membership.user_id, email: worker.email, role: "worker", home: "/employee/dashboard", agencyId: Number(worker.agency_id) };
  }
  const { data: client } = await admin.from("clients").select("id, agency_id, email").eq("id", id).maybeSingle();
  if (!client || !isCreatorTestAccount(client.email)) return null;
  const { data: membership } = await admin.from("agency_memberships")
    .select("user_id, role").eq("agency_id", client.agency_id).eq("client_id", client.id).eq("role", "client").eq("status", "active").maybeSingle();
  if (!membership) return null;
  return { userId: membership.user_id, email: client.email, role: "client", home: "/client/dashboard", agencyId: Number(client.agency_id) };
}

async function signInWithoutEmail(email: string) {
  const admin = createServiceClient();
  const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  const tokenHash = data?.properties?.hashed_token;
  if (error || !tokenHash) return { error: error?.message || "A secure test login could not be created" };
  const supabase = await createClient();
  const verified = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: "email" });
  return { error: verified.error?.message ?? null };
}

export async function enterCreatorTestAccount(formData: FormData) {
  const creator = await requireCreator();
  const target = await resolveTarget(String(formData.get("kind") ?? ""), String(formData.get("id") ?? ""));
  if (!target) creatorError("That test account is unavailable");
  await setCreatorTestSession({
    creatorId: creator.user.id,
    creatorEmail: creator.user.email || "",
    targetId: target.userId,
    targetEmail: target.email,
  });
  const result = await signInWithoutEmail(target.email);
  if (result.error) {
    await clearCreatorTestSession();
    creatorError(result.error);
  }
  const admin = createServiceClient();
  await admin.from("audit_logs").insert({
    agency_id: target.agencyId,
    actor_id: creator.user.id,
    entity_type: target.role,
    entity_id: target.userId,
    action: "creator_test_session_started",
  });
  redirect(target.home);
}

export async function exitCreatorTestAccount() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/auth/login");
  const testSession = await creatorTestSessionForUser(user.id);
  if (!testSession || !isCreatorTestAccount(user.email)) {
    await clearCreatorTestSession();
    redirect("/auth/login");
  }
  const admin = createServiceClient();
  const { data: creator, error } = await admin.auth.admin.getUserById(testSession.creatorId);
  if (error || creator.user.email?.toLowerCase() !== testSession.creatorEmail.toLowerCase() || !isPlatformAdmin(creator.user.email)) {
    await clearCreatorTestSession();
    redirect("/auth/login");
  }
  const result = await signInWithoutEmail(testSession.creatorEmail);
  if (result.error) {
    await clearCreatorTestSession();
    redirect(`/auth/login?error=${encodeURIComponent(result.error)}`);
  }
  await clearCreatorTestSession();
  redirect("/creator");
}
