import Link from "next/link";
import { notFound } from "next/navigation";
import { resendWorkerLink, reviewDocument, saveWorkerLocation, updateWorkerRoles } from "@/app/agency/actions";
import { DocumentForm } from "@/components/document-form";
import { Flash } from "@/components/flash";
import { QualificationList } from "@/components/qualification-list";
import { signedAvatarUrl } from "@/lib/avatars";
import { documentExpiryState } from "@/lib/domain/assignment";
import { documentLabel } from "@/lib/domain/qualifications";
import { textField } from "@/lib/domain/profile";
import { zonedToday } from "@/lib/dates";
import { loadAgencyTimeZone } from "@/lib/agency-timezone";
import { formatDate, formatWhen, labelStatus } from "@/lib/format";
import { one } from "@/lib/rows";
import { requireRole, SCHEDULER_ROLES, STAFF_ROLES } from "@/lib/session";
import { missingDatabaseChange, must } from "@/lib/errors";

export default async function WorkerPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; notice?: string }> }) {
  const { id } = await params;
  const query = await searchParams;
  const session = await requireRole(STAFF_ROLES);
  const workerId = Number(id);
  const fullWorker = await session.supabase.from("workers").select("id, display_name, email, phone, status, right_to_work_status, employee_number, preferred_locations, max_travel_miles, date_of_birth, postcode, latitude, longitude, address, emergency_contact, profiles(avatar_path), worker_roles(job_role_id, pay_rate, job_roles(name))").eq("id", workerId).eq("agency_id", session.membership.agency_id).maybeSingle();
  const { data: worker } = fullWorker.error && missingDatabaseChange(fullWorker.error)
    ? await must(session.supabase.from("workers").select("id, display_name, email, phone, status, right_to_work_status, employee_number, preferred_locations, max_travel_miles, postcode, latitude, longitude, address, emergency_contact, profiles(avatar_path), worker_roles(job_role_id, pay_rate, job_roles(name))").eq("id", workerId).eq("agency_id", session.membership.agency_id).maybeSingle())
    : await must(Promise.resolve(fullWorker));
  const { data: allRoles } = await must(session.supabase.from("job_roles").select("id, name, active").eq("agency_id", session.membership.agency_id).eq("active", true).order("name"));
  if (!worker) notFound();
  const { data: documents } = await must(session.supabase.from("worker_documents").select("id, document_type, status, share_code, checked_on, expires_on, storage_path, created_at").eq("worker_id", worker.id).order("created_at", { ascending: false }));
  const timeZone = await loadAgencyTimeZone(session.supabase, session.membership.agency_id);
  const today = zonedToday(timeZone);
  const noShowQuery = await session.supabase.from("shift_positions").select("id, no_show_recorded_at, bookings(starts_at, clients(company_name), venues(name))").eq("assigned_worker_id", worker.id).eq("agency_id", session.membership.agency_id).not("no_show_recorded_at", "is", null).order("no_show_recorded_at", { ascending: false }).limit(20);
  const noShows = noShowQuery.error && missingDatabaseChange(noShowQuery.error) ? [] : (noShowQuery.data ?? []);
  const canReview = (SCHEDULER_ROLES as readonly string[]).includes(session.membership.role);
  const canInvite = (SCHEDULER_ROLES as readonly string[]).includes(session.membership.role);
  const photoUrl = await signedAvatarUrl(session.supabase, one(worker.profiles)?.avatar_path);

  return (
    <>
      <Flash error={query.error} notice={query.notice} />
      <div className="intro">
        <div className="profilehead">
          {photoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={photoUrl} alt="" />
          ) : (
            <i>{worker.display_name.slice(0, 1).toUpperCase()}</i>
          )}
          <div>
            <h2>{worker.display_name}</h2>
            <p>{worker.email} · {worker.employee_number} · {labelStatus(worker.status)}{worker.phone ? ` · ${worker.phone}` : ""}</p>
          </div>
        </div>
        <Link className="secondary" href="/agency/people">All workers</Link>
      </div>
      <div className="card">
        <h3>Contact</h3>
        <p>{addressLine(worker.address) || "No address on file."}</p>
        <p>{"date_of_birth" in worker && typeof worker.date_of_birth === "string" ? `Date of birth ${formatDate(worker.date_of_birth)}` : "No date of birth on file."}</p>
        <p>{(worker.preferred_locations ?? []).length > 0 ? `Works in ${(worker.preferred_locations ?? []).join(", ")}` : "No preferred areas on file."}{worker.max_travel_miles != null ? ` · up to ${worker.max_travel_miles} miles` : ""}</p>
        <p>{emergencyLine(worker.emergency_contact) || "No emergency contact on file."}</p>
        <h3>Roles and pay</h3>
        <p>Bookings are only offered to this worker when the booking role is selected here.</p>
        {canInvite ? (
          <form action={updateWorkerRoles} className="role-grid">
            <input type="hidden" name="workerId" value={worker.id} />
            {(allRoles ?? []).map((role) => {
              const assigned = (worker.worker_roles ?? []).find((workerRole) => workerRole.job_role_id === role.id);
              return (
                <label className="role-option" key={role.id}>
                  <input name="roleIds" type="checkbox" value={role.id} defaultChecked={Boolean(assigned)} />
                  <span className="grow"><b>{role.name}</b><small>Eligible for {role.name} offers</small></span>
                  <span>£ <input aria-label={`${role.name} hourly pay`} name={`payRate_${role.id}`} type="number" min={0} max={500} step="0.25" defaultValue={Number(assigned?.pay_rate ?? 12.5).toFixed(2)} /></span>
                </label>
              );
            })}
            <button className="primary" type="submit">Save roles and offer eligibility</button>
          </form>
        ) : (
          <>
            {(worker.worker_roles ?? []).map((role, index) => <p key={index}>{one(role.job_roles)?.name} · £{Number(role.pay_rate).toFixed(2)} per hour</p>)}
            {(worker.worker_roles ?? []).length === 0 && <p>No role rate yet.</p>}
          </>
        )}
        {canInvite && (
          <form action={saveWorkerLocation} className="form">
            <h3 className="wide2">Location</h3>
            <p className="wide2">Optional. Used to rank this worker by distance to the venue. Leave the map point blank if you only have a postcode.</p>
            <input type="hidden" name="workerId" value={worker.id} />
            <label>Postcode<input name="postcode" defaultValue={worker.postcode ?? ""} maxLength={12} /></label>
            <label>Latitude<input name="latitude" type="number" step="0.000001" defaultValue={worker.latitude ?? ""} /></label>
            <label>Longitude<input name="longitude" type="number" step="0.000001" defaultValue={worker.longitude ?? ""} /></label>
            <div className="modalfoot wide2"><button className="secondary" type="submit">Save location</button></div>
          </form>
        )}
        {canInvite && worker.email && (
          <form action={resendWorkerLink}>
            <input type="hidden" name="workerId" value={worker.id} />
            <button className="secondary" type="submit">Resend sign-in link</button>
          </form>
        )}
      </div>
      {noShows.length > 0 && (
        <div className="card">
          <h3>Recorded no-shows</h3>
          {noShows.map((row) => {
            const booking = one(row.bookings);
            return (
              <div className="clientrow" key={row.id}>
                <div className="grow">
                  <b>{one(booking?.clients)?.company_name ?? "Client"} · {one(booking?.venues)?.name ?? "Venue"}</b>
                  <span>{booking?.starts_at ? formatWhen(booking.starts_at, timeZone) : ""}</span>
                </div>
                <span className="pill red">No show</span>
              </div>
            );
          })}
        </div>
      )}
      <QualificationList documents={documents ?? []} today={today} />
      <div className="card">
        <h3>Compliance</h3>
        {(documents ?? []).length === 0 && <p>No documents on file.</p>}
        {(documents ?? []).map((document) => {
          const expiry = documentExpiryState(document.expires_on, today);
          return (
            <div className="doc" key={document.id}>
              <div className="grow">
                <b>{documentLabel(document.document_type)}</b>
                <span>
                  {labelStatus(document.status)}
                  {document.checked_on ? ` · checked ${formatDate(document.checked_on)}` : ""}
                  {document.expires_on ? ` · expires ${formatDate(document.expires_on)}` : ""}
                  {document.share_code ? " · share code on file" : ""}
                </span>
              </div>
              {expiry === "expired" && <span className="pill red">Expired</span>}
              {expiry === "soon" && <span className="pill amber">Due soon</span>}
              {canReview && document.status === "pending" && (
                <form action={reviewDocument}>
                  <input type="hidden" name="documentId" value={document.id} />
                  <input type="hidden" name="workerId" value={worker.id} />
                  <button className="secondary" name="decision" value="reject" type="submit">Reject</button>
                  <button className="primary" name="decision" value="approve" type="submit">Verify</button>
                </form>
              )}
            </div>
          );
        })}
      </div>
      {canReview && <DocumentForm workerId={worker.id} />}
    </>
  );
}

function addressLine(value: unknown) {
  if (!value || typeof value !== "object") return "";
  const address = value as Record<string, unknown>;
  return [address.line1, address.city, address.postcode].filter((part) => typeof part === "string" && part).join(", ");
}

function emergencyLine(value: unknown) {
  if (!value || typeof value !== "object") return "";
  const contact = value as Record<string, unknown>;
  const name = textField(contact, "name");
  const phone = textField(contact, "phone");
  const relationship = textField(contact, "relationship");
  if (!name && !phone) return "";
  return `Emergency: ${[name, relationship, phone].filter(Boolean).join(" · ")}`;
}
