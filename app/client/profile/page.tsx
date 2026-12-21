import { updateClientProfile } from "@/app/client/actions";
import { Flash } from "@/components/flash";
import { requireRole } from "@/lib/session";
import { must } from "@/lib/errors";

export default async function ClientProfilePage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string }> }) {
  const params = await searchParams;
  const session = await requireRole(["client"]);
  const clientId = session.membership.client_id;
  if (!clientId) return <p className="form-error">This sign-in is not linked to a client record yet.</p>;
  const { data: client } = await must(session.supabase.from("clients").select("company_name, main_contact_name, email, phone").eq("id", clientId).maybeSingle());

  return (
    <>
      <Flash error={params.error} notice={params.notice} />
      <div className="intro"><div><h2>Profile</h2><p>{client?.company_name}. Update the contact details the agency uses for this account.</p></div></div>
      <form action={updateClientProfile} className="card form">
        <label>Contact name<input name="contact" required minLength={2} maxLength={120} defaultValue={client?.main_contact_name ?? ""} /></label>
        <label>Phone<input name="phone" maxLength={30} defaultValue={client?.phone ?? ""} /></label>
        <label className="wide2">Email<input name="email" type="email" required defaultValue={client?.email ?? ""} /></label>
        <div className="modalfoot wide2"><button className="primary" type="submit">Save details</button></div>
      </form>
    </>
  );
}
