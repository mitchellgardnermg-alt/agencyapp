import Link from "next/link";
import { zonedToday } from "@/lib/dates";
import { documentExpiryState } from "@/lib/domain/assignment";
import { documentLabel } from "@/lib/domain/qualifications";
import { formatDate, labelStatus } from "@/lib/format";
import { one } from "@/lib/rows";
import { requireRole, STAFF_ROLES } from "@/lib/session";
import { must } from "@/lib/errors";
import { loadAgencyTimeZone } from "@/lib/agency-timezone";

export default async function CompliancePage() {
  const session = await requireRole(STAFF_ROLES);
  const timeZone = await loadAgencyTimeZone(session.supabase, session.membership.agency_id);
  const today = zonedToday(timeZone);
  const { data: documents } = await must(session.supabase.from("worker_documents").select("id, document_type, status, expires_on, checked_on, worker_id, workers(display_name)").eq("agency_id", session.membership.agency_id).order("expires_on", { ascending: true, nullsFirst: false }));
  return (
    <>
      <div className="intro"><div><h2>Compliance</h2><p>Assignment stays blocked until right to work has evidence and a check date, and Level 2 food hygiene is verified and in date on the shift day.</p></div></div>
      <div className="card">
        {(documents ?? []).length === 0 && <p>No documents have been submitted yet.</p>}
        {(documents ?? []).map((document) => {
          const expiry = documentExpiryState(document.expires_on, today);
          return (
            <div className="doc" key={document.id}>
              <div className="grow">
                <b><Link href={`/agency/people/${document.worker_id}`}>{one(document.workers)?.display_name ?? "Worker"}</Link></b>
                <span>{documentLabel(document.document_type)} · {labelStatus(document.status)}{document.expires_on ? ` · expires ${formatDate(document.expires_on)}` : ""}</span>
              </div>
              {document.status === "pending" && <span className="pill amber">Needs review</span>}
              {expiry === "expired" && <span className="pill red">Expired</span>}
              {expiry === "soon" && <span className="pill amber">Due soon</span>}
            </div>
          );
        })}
      </div>
    </>
  );
}
