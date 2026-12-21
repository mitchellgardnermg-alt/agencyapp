import { requestErasure, updateWorkerProfile } from "@/app/employee/actions";
import { DocumentForm } from "@/components/document-form";
import { Flash } from "@/components/flash";
import { documentExpiryState } from "@/lib/domain/assignment";
import { londonToday } from "@/lib/dates";
import { formatDate, labelStatus } from "@/lib/format";
import { requireRole } from "@/lib/session";
import { must } from "@/lib/errors";

function jsonField(value: unknown, key: string) {
  if (!value || typeof value !== "object") return "";
  const field = (value as Record<string, unknown>)[key];
  return typeof field === "string" ? field : "";
}

export default async function ProfilePage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string }> }) {
  const params = await searchParams;
  const session = await requireRole(["worker"]);
  const workerId = session.membership.worker_id;
  if (!workerId) return <p className="form-error">This sign-in is not linked to a worker record yet.</p>;
  const [{ data: worker }, { data: documents }] = await Promise.all([
    must(session.supabase.from("workers").select("display_name, email, phone, right_to_work_status, address, emergency_contact").eq("id", workerId).maybeSingle()),
    must(session.supabase.from("worker_documents").select("id, document_type, status, expires_on, checked_on").eq("worker_id", workerId).order("created_at", { ascending: false })),
  ]);
  const today = londonToday();

  return (
    <>
      <Flash error={params.error} notice={params.notice} />
      <div className="intro"><div><h2>{worker?.display_name}</h2><p>{worker?.email}{worker?.phone ? ` · ${worker.phone}` : ""}</p></div></div>
      <form action={updateWorkerProfile} className="card form">
        <h3 className="wide2">Your details</h3>
        <p className="wide2">The agency sees these changes in the audit log. Pay rates and documents stay with the agency.</p>
        <label>Name<input name="name" required minLength={2} maxLength={120} defaultValue={worker?.display_name ?? ""} /></label>
        <label>Phone<input name="phone" maxLength={30} defaultValue={worker?.phone ?? ""} /></label>
        <label className="wide2">Address<input name="line1" maxLength={160} defaultValue={jsonField(worker?.address, "line1")} /></label>
        <label>City<input name="city" maxLength={80} defaultValue={jsonField(worker?.address, "city")} /></label>
        <label>Postcode<input name="postcode" maxLength={12} defaultValue={jsonField(worker?.address, "postcode")} /></label>
        <label>Emergency contact<input name="emergencyName" maxLength={120} defaultValue={jsonField(worker?.emergency_contact, "name")} /></label>
        <label>Emergency phone<input name="emergencyPhone" maxLength={30} defaultValue={jsonField(worker?.emergency_contact, "phone")} /></label>
        <div className="modalfoot wide2"><button className="primary" type="submit">Save details</button></div>
      </form>
      <div className="card">
        <h3>Your documents</h3>
        <p>Right to work is {labelStatus(worker?.right_to_work_status ?? "pending")}. You can submit evidence here. The agency verifies it.</p>
        {(documents ?? []).length === 0 && <p>Nothing uploaded yet.</p>}
        {(documents ?? []).map((document) => (
          <div className="doc" key={document.id}>
            <div className="grow">
              <b>{document.document_type === "food_hygiene_l2" ? "Food hygiene Level 2" : "Right to work"}</b>
              <span>{labelStatus(document.status)}{document.expires_on ? ` · expires ${formatDate(document.expires_on)}` : ""}</span>
            </div>
            {documentExpiryState(document.expires_on, today) === "expired" && <span className="pill red">Expired</span>}
          </div>
        ))}
      </div>
      <DocumentForm workerId={workerId} />
      <div className="card">
        <h3>Your data</h3>
        <p>You can download a copy of the details this agency holds, or ask them to anonymise your record. Right-to-work evidence is kept for your employment and for two years after you leave.</p>
        <form action="/api/privacy/export" method="post"><button className="secondary" type="submit">Download my data</button></form>
        <form action={requestErasure} className="form">
          <label className="wide2">Note for the agency<textarea name="note" placeholder="Optional" /></label>
          <div className="modalfoot wide2"><button className="secondary" type="submit">Request deletion</button></div>
        </form>
        <p><a href="/privacy">Privacy notice</a></p>
      </div>
    </>
  );
}
