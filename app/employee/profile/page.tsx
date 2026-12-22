import { removeWorkerPhoto, requestErasure, updateWorkerPhoto, updateWorkerProfile } from "@/app/employee/actions";
import { Completeness } from "@/components/completeness";
import { DocumentForm } from "@/components/document-form";
import { FieldError, ProfileForm, SaveButton } from "@/components/profile-form";
import { DocumentRows, QualificationList } from "@/components/qualification-list";
import { Flash } from "@/components/flash";
import { loadAgencyTimeZone } from "@/lib/agency-timezone";
import { zonedToday } from "@/lib/dates";
import { textField, workerCompleteness } from "@/lib/domain/profile";
import { isQualification } from "@/lib/domain/qualifications";
import { labelStatus } from "@/lib/format";
import { signedAvatarUrl } from "@/lib/avatars";
import { requireRole } from "@/lib/session";
import { missingDatabaseChange, must } from "@/lib/errors";

export default async function ProfilePage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string }> }) {
  const params = await searchParams;
  const session = await requireRole(["worker"]);
  const workerId = session.membership.worker_id;
  if (!workerId) return <p className="form-error">This sign-in is not linked to a worker record yet.</p>;
  const fullWorker = await session.supabase.from("workers").select("display_name, email, phone, right_to_work_status, address, emergency_contact, preferred_locations, max_travel_miles, date_of_birth").eq("id", workerId).maybeSingle();
  const workerQuery = fullWorker.error && missingDatabaseChange(fullWorker.error)
    ? session.supabase.from("workers").select("display_name, email, phone, right_to_work_status, address, emergency_contact, preferred_locations, max_travel_miles").eq("id", workerId).maybeSingle()
    : Promise.resolve(fullWorker);
  const [{ data: worker }, { data: profile }, { data: documents }] = await Promise.all([
    must(workerQuery),
    must(session.supabase.from("profiles").select("avatar_path").eq("id", session.user.id).maybeSingle()),
    must(session.supabase.from("worker_documents").select("id, document_type, status, expires_on, checked_on").eq("worker_id", workerId).order("created_at", { ascending: false })),
  ]);
  const timeZone = await loadAgencyTimeZone(session.supabase, session.membership.agency_id);
  const today = zonedToday(timeZone);
  const rows = documents ?? [];
  const photoUrl = await signedAvatarUrl(session.supabase, profile?.avatar_path);
  const hasRightToWork = rows.some((document) => document.document_type === "right_to_work" && document.status !== "rejected");
  const hasFoodHygiene = rows.some((document) => document.document_type === "food_hygiene_l2" && document.status !== "rejected");
  const score = workerCompleteness({
    name: worker?.display_name ?? "",
    phone: worker?.phone ?? "",
    line1: textField(worker?.address, "line1"),
    city: textField(worker?.address, "city"),
    postcode: textField(worker?.address, "postcode"),
    emergencyName: textField(worker?.emergency_contact, "name"),
    emergencyPhone: textField(worker?.emergency_contact, "phone"),
    dateOfBirth: worker && "date_of_birth" in worker && typeof worker.date_of_birth === "string" ? worker.date_of_birth : "",
    hasPhoto: Boolean(profile?.avatar_path),
    hasRightToWork,
    hasFoodHygiene,
  });
  const areas = (worker?.preferred_locations ?? []).join(", ");

  return (
    <>
      <Flash error={params.error} notice={params.notice} />
      <div className="intro"><div><h2>Your profile</h2><p>{worker?.email}. The agency sees these changes in the audit log. Pay rates stay with the agency.</p></div></div>
      <Completeness score={score} />
      <div className="card">
        <h3>Profile photo</h3>
        <div className="photobox">
          {photoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={photoUrl} alt="" />
          ) : (
            <i className="avatar">{(worker?.display_name ?? "W").slice(0, 1).toUpperCase()}</i>
          )}
          <div className="grow">
            <p>Clients see this photo on the workers assigned to their shifts.</p>
            <form action={updateWorkerPhoto} className="photoactions">
              <label className="wide2">Photo<input name="photo" type="file" accept="image/png,image/jpeg,image/webp" required /></label>
              <div className="modalfoot wide2"><button className="primary" type="submit">{photoUrl ? "Replace photo" : "Upload photo"}</button></div>
            </form>
            {photoUrl && (
              <form action={removeWorkerPhoto}>
                <button className="secondary" type="submit">Remove photo</button>
              </form>
            )}
          </div>
        </div>
      </div>
      <ProfileForm action={updateWorkerProfile}>
        <h3 className="wide2">Your details</h3>
        <label>Full name
          <input name="name" required minLength={2} maxLength={120} defaultValue={worker?.display_name ?? ""} autoComplete="name" />
          <FieldError name="name" />
        </label>
        <label>Phone
          <input name="phone" maxLength={30} defaultValue={worker?.phone ?? ""} autoComplete="tel" inputMode="tel" />
          <FieldError name="phone" />
        </label>
        <label>Date of birth
          <input name="dateOfBirth" type="date" defaultValue={worker && "date_of_birth" in worker && typeof worker.date_of_birth === "string" ? worker.date_of_birth : ""} />
          <FieldError name="dateOfBirth" />
        </label>
        <label>Areas you can work
          <input name="areas" maxLength={400} defaultValue={areas} placeholder="Southwark, City, Canary Wharf" />
          <FieldError name="areas" />
        </label>
        <label className="wide2">Address
          <input name="line1" maxLength={160} defaultValue={textField(worker?.address, "line1")} autoComplete="address-line1" />
          <FieldError name="line1" />
        </label>
        <label>City
          <input name="city" maxLength={80} defaultValue={textField(worker?.address, "city")} autoComplete="address-level2" />
          <FieldError name="city" />
        </label>
        <label>Postcode
          <input name="postcode" maxLength={12} defaultValue={textField(worker?.address, "postcode")} autoComplete="postal-code" />
          <FieldError name="postcode" />
        </label>
        <label>Furthest travel (miles)
          <input name="maxTravel" inputMode="decimal" defaultValue={worker?.max_travel_miles ?? ""} />
          <FieldError name="maxTravel" />
        </label>
        <label>Emergency contact
          <input name="emergencyName" maxLength={120} defaultValue={textField(worker?.emergency_contact, "name")} />
          <FieldError name="emergencyName" />
        </label>
        <label>Emergency phone
          <input name="emergencyPhone" maxLength={30} defaultValue={textField(worker?.emergency_contact, "phone")} inputMode="tel" />
          <FieldError name="emergencyPhone" />
        </label>
        <label className="wide2">Relationship
          <input name="emergencyRelationship" maxLength={80} defaultValue={textField(worker?.emergency_contact, "relationship")} placeholder="Partner, parent, friend" />
          <FieldError name="emergencyRelationship" />
        </label>
        <div className="modalfoot wide2"><SaveButton>Save details</SaveButton></div>
      </ProfileForm>
      <nav className="profilenav" aria-label="Profile sections">
        <a href="#qualifications">Qualifications</a>
        <a href="#right-to-work">Right to work · {labelStatus(worker?.right_to_work_status ?? "pending")}</a>
        <a href="#privacy">Privacy</a>
      </nav>
      <div id="qualifications">
        <QualificationList documents={rows} today={today} />
        <DocumentForm workerId={workerId} focus="qualifications" />
      </div>
      <details className="card profilesection" id="right-to-work" open={worker?.right_to_work_status !== "verified"}>
        <summary>Right to work · {labelStatus(worker?.right_to_work_status ?? "pending")}</summary>
        <p>You can submit evidence here. The agency verifies it, and it is kept for your employment and for two years after you leave.</p>
        <DocumentRows documents={rows.filter((document) => !isQualification(document.document_type))} today={today} />
        <DocumentForm workerId={workerId} focus="compliance" />
      </details>
      <details className="card profilesection" id="privacy">
        <summary>Your data and privacy</summary>
        <p>You can download a copy of the details this agency holds, or ask them to anonymise your record. Right-to-work evidence is kept for your employment and for two years after you leave.</p>
        <form action="/api/privacy/export" method="post"><button className="secondary" type="submit">Download my data</button></form>
        <form action={requestErasure} className="form">
          <label className="wide2">Note for the agency<textarea name="note" placeholder="Optional" /></label>
          <div className="modalfoot wide2"><button className="secondary" type="submit">Request deletion</button></div>
        </form>
        <p><a href="/privacy">Privacy notice</a></p>
      </details>
    </>
  );
}
