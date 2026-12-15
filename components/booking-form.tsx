"use client";

import { useMemo, useState } from "react";

type Client = { id: number; company_name: string };
type Venue = { id: number; client_id: number; name: string };
type Role = { id: number; name: string };

export function BookingForm({
  action,
  clients,
  venues,
  roles,
}: {
  action: (formData: FormData) => void;
  clients: Client[];
  venues: Venue[];
  roles: Role[];
}) {
  const [clientId, setClientId] = useState(clients[0]?.id ?? 0);
  const [venueId, setVenueId] = useState(venues.find((venue) => venue.client_id === clients[0]?.id)?.id ?? 0);
  const [roleId, setRoleId] = useState(roles[0]?.id ?? 0);
  const venueChoices = useMemo(() => venues.filter((venue) => venue.client_id === clientId), [venues, clientId]);

  if (!clients.length || !roles.length) {
    return <div className="card"><h3>Add a client and a role first</h3><p>Bookings need a venue and a job role from this agency.</p></div>;
  }

  return (
    <form action={action} className="card form">
      <label>Client
        <select name="clientId" value={clientId} onChange={(event) => {
          const next = Number(event.target.value);
          setClientId(next);
          setVenueId(venues.find((venue) => venue.client_id === next)?.id ?? 0);
        }}>
          {clients.map((client) => <option key={client.id} value={client.id}>{client.company_name}</option>)}
        </select>
      </label>
      <label>Venue
        <select name="venueId" value={venueId} onChange={(event) => setVenueId(Number(event.target.value))}>
          {venueChoices.map((venue) => <option key={venue.id} value={venue.id}>{venue.name}</option>)}
        </select>
      </label>
      <label>Role
        <select name="roleId" value={roleId} onChange={(event) => setRoleId(Number(event.target.value))}>
          {roles.map((role) => <option key={role.id} value={role.id}>{role.name}</option>)}
        </select>
      </label>
      <label>Workers required<input name="needed" type="number" min={1} max={50} defaultValue={1} required /></label>
      <label>Date<input name="date" type="date" required /></label>
      <label>Hours<div><input name="start" type="time" defaultValue="17:00" required /><input name="end" type="time" defaultValue="23:00" required /></div></label>
      <label>Unpaid break (minutes)<input name="breakMinutes" type="number" min={0} max={180} defaultValue={30} required /></label>
      <label>Default pay (£/hour)<input name="payRate" type="number" min={0} step="0.25" defaultValue={12.5} required /></label>
      <label>Client charge (£/hour)<input name="chargeRate" type="number" min={0} step="0.25" defaultValue={18.5} required /></label>
      <label className="wide2">Instructions<textarea name="instructions" placeholder="Uniform, entrance, who to ask for" /></label>
      {!venueChoices.length && <p className="form-error">This client has no venue yet. Add one on the client page.</p>}
      <div className="modalfoot"><button className="primary" type="submit" disabled={!venueChoices.length}>Create booking</button></div>
    </form>
  );
}
