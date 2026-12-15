import { createRole } from "@/app/agency/actions";
import { signOut } from "@/app/auth/login/actions";
import { Flash } from "@/components/flash";
import { ADMIN_ROLES, requireRole, STAFF_ROLES } from "@/lib/session";

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string }> }) {
  const params = await searchParams;
  const session = await requireRole(STAFF_ROLES);
  const [{ data: agency }, { data: profile }, { data: roles }] = await Promise.all([
    session.supabase.from("agencies").select("name, timezone, currency, vat_rate").eq("id", session.membership.agency_id).single(),
    session.supabase.from("profiles").select("full_name, email").eq("id", session.user.id).single(),
    session.supabase.from("job_roles").select("id, name, active").eq("agency_id", session.membership.agency_id).order("name"),
  ]);
  const canEdit = (ADMIN_ROLES as readonly string[]).includes(session.membership.role);

  return (
    <>
      <Flash error={params.error} notice={params.notice} />
      <div className="card">
        <h2>{agency?.name}</h2>
        <p>{profile?.full_name} · {profile?.email}</p>
        <p>{agency?.timezone} · {agency?.currency} · VAT {agency?.vat_rate}%</p>
        <form action={signOut}><button className="secondary" type="submit">Sign out</button></form>
      </div>
      <div className="card">
        <h3>Job roles</h3>
        {(roles ?? []).map((role) => <p key={role.id}>{role.name}{role.active ? "" : " · inactive"}</p>)}
        {canEdit && (
          <form action={createRole} className="form">
            <label>New role<input name="name" required /></label>
            <label>Description<input name="description" /></label>
            <div className="modalfoot"><button className="primary" type="submit">Add role</button></div>
          </form>
        )}
      </div>
    </>
  );
}
