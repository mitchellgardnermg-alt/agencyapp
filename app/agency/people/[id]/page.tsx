import Link from "next/link";
import { notFound } from "next/navigation";
import { resendWorkerLink, reviewDocument, saveWorkerLocation } from "@/app/agency/actions";
import { DocumentForm } from "@/components/document-form";
import { Flash } from "@/components/flash";
import { documentExpiryState } from "@/lib/domain/assignment";
import { londonToday } from "@/lib/dates";
import { formatDate, labelStatus } from "@/lib/format";
import { one } from "@/lib/rows";
import { requireRole, SCHEDULER_ROLES, STAFF_ROLES } from "@/lib/session";
import { must } from "@/lib/errors";

export default async function WorkerPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; notice?: string }> }) {
  const { id } = await params;
  const query = await searchParams;
  const session = await requireRole(STAFF_ROLES);
  const workerId = Number(id);
  const { data: worker } = await must(session.supabase.from("workers").select("id, display_name, email, phone, status, right_to_work_status, employee_number, preferred_locations, postcode, latitude, longitude, address, emergency_contact, worker_roles(pay_rate, job_roles(name))").eq("id", workerId).eq("agency_id", session.membership.agency_id).maybeSingle());
  if (!worker) notFound();
  const { data: documents } = await must(session.supabase.from("worker_documents").select("id, document_type, status, share_code, checked_on, expires_on, storage_path, created_at").eq("worker_id", worker.id).order("created_at", { ascending: false }));
  const today = londonToday();
  const canReview = (SCHEDULER_ROLES as readonly string[]).includes(session.membership.role);
  const canInvite = (SCHEDULER_ROLES as readonly string[]).includes(session.membership.role);

  return (
    <>
      <Flash error={query.error} notice={query.notice} />
      <div className="intro">
        <div>
          <h2>{worker.display_name}</h2>
          <p>{worker.email} · {worker.employee_number} · {labelStatus(worker.status)}{worker.phone ? ` · ${worker.phone}` : ""}</p>
        </div>
        <Link className="secondary" href="/agency/people">All workers</Link>
      </div>
      <div className="card">
        <h3>Contact</h3>
        <p>{addressLine(worker.address) || "No address on file."}</p>
        <p>{emergencyLine(worker.emergency_contact) || "No emergency contact on file."}</p>
        <h3>Roles and pay</h3>
        {(worker.worker_roles ?? []).map((role, index) => <p key={index}>{one(role.job_roles)?.name} · £{Number(role.pay_rate).toFixed(2)} per hour</p>)}
        {(worker.worker_roles ?? []).length === 0 && <p>No role rate yet.</p>}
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
      <div className="card">
        <h3>Compliance</h3>
        {(documents ?? []).length === 0 && <p>No documents on file.</p>}
        {(documents ?? []).map((document) => {
          const expiry = documentExpiryState(document.expires_on, today);
          return (
            <div className="doc" key={document.id}>
              <div className="grow">
                <b>{document.document_type === "food_hygiene_l2" ? "Food hygiene Level 2" : "Right to work"}</b>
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
  const name = typeof contact.name === "string" ? contact.name : "";
  const phone = typeof contact.phone === "string" ? contact.phone : "";
  if (!name && !phone) return "";
  return `Emergency: ${[name, phone].filter(Boolean).join(" · ")}`;
}
