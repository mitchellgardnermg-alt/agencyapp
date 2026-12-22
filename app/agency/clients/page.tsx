import { createClientAccount, updateVenuePin } from "@/app/agency/actions";
import { Flash } from "@/components/flash";
import { textField } from "@/lib/domain/profile";
import { ADMIN_ROLES, requireRole, SCHEDULER_ROLES, STAFF_ROLES } from "@/lib/session";
import { missingDatabaseChange, must } from "@/lib/errors";

export default async function ClientsPage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string }> }) {
  const params = await searchParams;
  const session = await requireRole(STAFF_ROLES);
  const fullClients = await session.supabase.from("clients").select("id, company_name, main_contact_name, email, phone, status, address, billing_address, venues(id, name, latitude, longitude)").eq("agency_id", session.membership.agency_id).order("company_name");
  const clients = fullClients.error && missingDatabaseChange(fullClients.error)
    ? (await must(session.supabase.from("clients").select("id, company_name, main_contact_name, email, phone, status, billing_address, venues(id, name, latitude, longitude)").eq("agency_id", session.membership.agency_id).order("company_name"))).data
    : (await must(Promise.resolve(fullClients))).data;
  const canAdd = (ADMIN_ROLES as readonly string[]).includes(session.membership.role);
  const canPin = (SCHEDULER_ROLES as readonly string[]).includes(session.membership.role);

  return (
    <>
      <Flash error={params.error} notice={params.notice} />
      <div className="intro"><div><h2>Clients</h2><p>Each client gets a venue and a sign-in link. They approve hours. They do not see worker notes or pay rates.</p></div></div>
      {canAdd && (
        <form action={createClientAccount} className="card form">
          <label>Company<input name="company" required /></label>
          <label>Contact name<input name="contact" /></label>
          <label>Email<input name="email" type="email" required /></label>
          <label>Phone<input name="phone" maxLength={30} inputMode="tel" autoComplete="tel" /></label>
          <label>First venue<input name="venue" required placeholder="Southwark Kitchen" /></label>
          <label>Address<input name="line1" required /></label>
          <label>City<input name="city" required defaultValue="London" /></label>
          <label>Postcode<input name="postcode" required /></label>
          <label>Latitude<input name="latitude" inputMode="decimal" placeholder="51.5074" /></label>
          <label>Longitude<input name="longitude" inputMode="decimal" placeholder="-0.1278" /></label>
          <div className="modalfoot"><button className="primary" type="submit">Add client and email sign-in link</button></div>
        </form>
      )}
      <div className="card">
        {(clients ?? []).length === 0 && <p>No clients yet.</p>}
        {(clients ?? []).map((client) => (
          <div className="clientrow" key={client.id}>
            <div className="grow">
              <b>{client.company_name}</b>
              <span>{[client.main_contact_name, client.phone, client.email].filter(Boolean).join(" · ")}</span>
              <span>{[textField("address" in client ? client.address : null, "line1"), textField("address" in client ? client.address : null, "city"), textField("address" in client ? client.address : null, "postcode")].filter(Boolean).join(", ") || "No company address yet"}</span>
              {(client.venues ?? []).map((venue) => (
                <form action={updateVenuePin} key={venue.id} className="approve-actions">
                  <span>{venue.name}{venue.latitude != null ? ` · pin ${venue.latitude}, ${venue.longitude}` : " · no clock-in pin"}</span>
                  {canPin && (
                    <>
                      <input name="latitude" inputMode="decimal" placeholder="Latitude" defaultValue={venue.latitude ?? ""} required />
                      <input name="longitude" inputMode="decimal" placeholder="Longitude" defaultValue={venue.longitude ?? ""} required />
                      <input type="hidden" name="venueId" value={venue.id} />
                      <button className="secondary" type="submit">Save pin</button>
                    </>
                  )}
                </form>
              ))}
            </div>
            <span className="pill">{client.status}</span>
          </div>
        ))}
      </div>
    </>
  );
}
