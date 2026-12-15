import { createClientAccount } from "@/app/agency/actions";
import { Flash } from "@/components/flash";
import { ADMIN_ROLES, requireRole, STAFF_ROLES } from "@/lib/session";

export default async function ClientsPage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string }> }) {
  const params = await searchParams;
  const session = await requireRole(STAFF_ROLES);
  const { data: clients } = await session.supabase.from("clients").select("id, company_name, main_contact_name, email, phone, status, venues(id, name)").eq("agency_id", session.membership.agency_id).order("company_name");
  const canAdd = (ADMIN_ROLES as readonly string[]).includes(session.membership.role);

  return (
    <>
      <Flash error={params.error} notice={params.notice} />
      <div className="intro"><div><h2>Clients</h2><p>Each client gets a venue and a sign-in link. They approve hours. They do not see worker notes or pay rates.</p></div></div>
      {canAdd && (
        <form action={createClientAccount} className="card form">
          <label>Company<input name="company" required /></label>
          <label>Contact name<input name="contact" /></label>
          <label>Email<input name="email" type="email" required /></label>
          <label>Phone<input name="phone" /></label>
          <label>First venue<input name="venue" required placeholder="Southwark Kitchen" /></label>
          <label>Address<input name="line1" required /></label>
          <label>City<input name="city" required defaultValue="London" /></label>
          <label>Postcode<input name="postcode" required /></label>
          <div className="modalfoot"><button className="primary" type="submit">Add client and email sign-in link</button></div>
        </form>
      )}
      <div className="card">
        {(clients ?? []).length === 0 && <p>No clients yet.</p>}
        {(clients ?? []).map((client) => (
          <div className="clientrow" key={client.id}>
            <div className="grow">
              <b>{client.company_name}</b>
              <span>{client.email} · {(client.venues ?? []).map((venue) => venue.name).join(", ") || "No venue"}</span>
            </div>
            <span className="pill">{client.status}</span>
          </div>
        ))}
      </div>
    </>
  );
}
