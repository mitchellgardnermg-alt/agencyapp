import { anonymiseWorker } from "@/app/agency/account-actions";
import { Flash } from "@/components/flash";
import { one } from "@/lib/rows";
import { ADMIN_ROLES, requireRole } from "@/lib/session";
import { must } from "@/lib/errors";

export default async function PrivacyPage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string }> }) {
  const params = await searchParams;
  const session = await requireRole(ADMIN_ROLES);
  const [{ data: requests }, { data: workers }] = await Promise.all([
    must(session.supabase.from("privacy_requests").select("id, kind, status, note, created_at, workers(display_name)").eq("agency_id", session.membership.agency_id).order("created_at", { ascending: false }).limit(50)),
    must(session.supabase.from("workers").select("id, display_name, status, left_on").eq("agency_id", session.membership.agency_id).order("display_name")),
  ]);

  return (
    <>
      <Flash error={params.error} notice={params.notice} />
      <div className="pageintro">
        <h2>Privacy</h2>
        <p>Anonymising a worker clears their name, email and phone, closes their sign-in, and records the date they left. Right-to-work evidence is kept for the employment and for two years after that date, in line with Home Office guidance. It cannot be deleted earlier.</p>
      </div>
      <div className="card">
        <h3>Requests</h3>
        {(requests ?? []).length === 0 && <p>No export or deletion requests yet.</p>}
        {(requests ?? []).map((request) => (
          <div className="doc" key={request.id}>
            <div className="grow">
              <b>{request.kind === "erasure" ? "Deletion" : "Export"} · {one(request.workers)?.display_name ?? "Worker"}</b>
              <span>{request.status}{request.note ? ` · ${request.note}` : ""}</span>
            </div>
          </div>
        ))}
      </div>
      <form action={anonymiseWorker} className="card form">
        <h3 className="wide2">Anonymise a worker</h3>
        <label>Worker
          <select name="workerId" required defaultValue="">
            <option value="" disabled>Choose a worker</option>
            {(workers ?? []).filter((worker) => worker.status !== "inactive").map((worker) => (
              <option key={worker.id} value={worker.id}>{worker.display_name}</option>
            ))}
          </select>
        </label>
        <div className="modalfoot"><button className="primary" type="submit">Anonymise</button></div>
      </form>
    </>
  );
}
