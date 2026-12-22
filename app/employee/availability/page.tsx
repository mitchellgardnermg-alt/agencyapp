import { removeAvailability, saveAvailability } from "@/app/employee/actions";
import { Flash } from "@/components/flash";
import { loadAgencyTimeZone } from "@/lib/agency-timezone";
import { formatWhen } from "@/lib/format";
import { requireRole } from "@/lib/session";
import { must } from "@/lib/errors";

export default async function AvailabilityPage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string }> }) {
  const params = await searchParams;
  const session = await requireRole(["worker"]);
  const workerId = session.membership.worker_id;
  const [{ data: windows }, timeZone] = await Promise.all([
    workerId
      ? must(session.supabase.from("availability").select("id, starts_at, ends_at, kind, notes").eq("worker_id", workerId).order("starts_at"))
      : Promise.resolve({ data: [] as { id: number; starts_at: string; ends_at: string; kind: string; notes: string | null }[] }),
    loadAgencyTimeZone(session.supabase, session.membership.agency_id),
  ]);

  return (
    <>
      <Flash error={params.error} notice={params.notice} />
      <div className="intro">
        <div>
          <h2>Availability</h2>
          <p>You are only offered or assigned a shift when an available window covers it, and you have not marked that time unavailable. Times use {timeZone}.</p>
        </div>
      </div>
      <form action={saveAvailability} className="card form">
        <label>Date<input name="date" type="date" required /></label>
        <label>From<input name="start" type="time" required defaultValue="09:00" /></label>
        <label>Until<input name="end" type="time" required defaultValue="17:00" /></label>
        <label>Type
          <select name="kind" defaultValue="available">
            <option value="available">Available</option>
            <option value="unavailable">Unavailable</option>
          </select>
        </label>
        <label>Note<input name="notes" placeholder="Optional" /></label>
        <div className="modalfoot"><button className="primary" type="submit">Save window</button></div>
      </form>
      <div className="card">
        {(windows ?? []).length === 0 && <p>No windows yet. A blank calendar means you cannot be assigned.</p>}
        {(windows ?? []).map((window) => (
          <div className="clientrow" key={window.id}>
            <div className="grow">
              <b>{window.kind === "available" ? "Available" : "Unavailable"}</b>
              <span>{formatWhen(window.starts_at, timeZone)} – {formatWhen(window.ends_at, timeZone)}{window.notes ? ` · ${window.notes}` : ""}</span>
            </div>
            <form action={removeAvailability}>
              <input type="hidden" name="id" value={window.id} />
              <button className="rowbtn" type="submit">Remove</button>
            </form>
          </div>
        ))}
      </div>
    </>
  );
}
