"use client";

import { useMemo, useState } from "react";

type Client = { id: number; company_name: string };
type Venue = { id: number; client_id: number; name: string };
type Role = { id: number; name: string; default_pay_rate?: number | null; default_charge_rate?: number | null };

export function BookingForm({
  action,
  clients,
  venues,
  roles,
  error,
}: {
  action: (formData: FormData) => void;
  clients: Client[];
  venues: Venue[];
  roles: Role[];
  error?: string;
}) {
  const [clientId, setClientId] = useState(clients[0]?.id ?? 0);
  const [venueId, setVenueId] = useState(venues.find((venue) => venue.client_id === clients[0]?.id)?.id ?? 0);
  const [roleId, setRoleId] = useState(roles[0]?.id ?? 0);
  const [payRate, setPayRate] = useState(String(roles[0]?.default_pay_rate ?? 12.5));
  const [chargeRate, setChargeRate] = useState(String(roles[0]?.default_charge_rate ?? 18.5));
  const venueChoices = useMemo(() => venues.filter((venue) => venue.client_id === clientId), [venues, clientId]);
  function chooseRole(next: number) {
    setRoleId(next);
    const role = roles.find((item) => item.id === next);
    if (role?.default_pay_rate != null) setPayRate(String(role.default_pay_rate));
    if (role?.default_charge_rate != null) setChargeRate(String(role.default_charge_rate));
  }

  if (!clients.length || !roles.length) {
    return (
      <div className="card">
        {error && <p className="form-error" role="alert">{error}</p>}
        <h3>Add a client and a role first</h3>
        <p>Bookings need a venue and a job role from this agency.</p>
      </div>
    );
  }

  return (
    <form action={action} className="card form">
      {error && <p className="form-error wide2" role="alert">{error}</p>}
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
        <select name="roleId" value={roleId} onChange={(event) => chooseRole(Number(event.target.value))}>
          {roles.map((role) => <option key={role.id} value={role.id}>{role.name}</option>)}
        </select>
      </label>
      <label>Workers required<input name="needed" type="number" min={1} max={50} defaultValue={1} required /></label>
      <label>Date<input name="date" type="date" required /></label>
      <label>Hours<div><input name="start" type="time" defaultValue="17:00" required /><input name="end" type="time" defaultValue="23:00" required /></div></label>
      <label>Unpaid break (minutes)<input name="breakMinutes" type="number" min={0} max={180} defaultValue={30} required /></label>
      <label>Default pay (£/hour)<input name="payRate" type="number" min={0} step="0.25" value={payRate} onChange={(event) => setPayRate(event.target.value)} required /></label>
      <label>Client charge (£/hour)<input name="chargeRate" type="number" min={0} step="0.25" value={chargeRate} onChange={(event) => setChargeRate(event.target.value)} required /></label>
      <label className="wide2">Instructions<textarea name="instructions" placeholder="Uniform, entrance, who to ask for" /></label>
      <fieldset className="wide2 dispatch-options">
        <legend>How should this booking be filled?</legend>
        <label>
          <input name="dispatchMode" type="radio" value="automatic" defaultChecked />
          <span><b>Send offers automatically</b><small>Immediately offer each position to the best available worker whose profile includes the selected role.</small></span>
        </label>
        <label>
          <input name="dispatchMode" type="radio" value="manual" />
          <span><b>Assign workers myself</b><small>Create the booking without sending offers, then choose workers on the booking page.</small></span>
        </label>
      </fieldset>
      {!venueChoices.length && <p className="form-error">This client has no venue yet. Add one on the client page.</p>}
      <div className="modalfoot"><button className="primary" type="submit" disabled={!venueChoices.length}>Create booking</button></div>
    </form>
  );
}
