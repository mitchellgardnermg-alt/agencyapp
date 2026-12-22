import { documentExpiryState } from "@/lib/domain/assignment";
import { documentLabel } from "@/lib/domain/qualifications";
import { zonedToday } from "@/lib/dates";
import { formatDate, labelStatus } from "@/lib/format";
import { openWorkerFrame, workerProfile } from "@/lib/platform/preview";

export const dynamic = "force-dynamic";

export default async function WorkerPreviewProfile({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const frame = await openWorkerFrame(id);
  if (frame.status !== "ok") return null;
  const profile = await workerProfile(frame.worker.id);
  if (!profile) return <p className="form-error">This worker record could not be read.</p>;
  const today = zonedToday(frame.worker.timeZone);
  return (
    <>
      <div className="intro"><div><h2>{profile.name}</h2><p>{profile.email}{profile.phone ? ` · ${profile.phone}` : ""}</p></div></div>
      <div className="card">
        <h3>Your documents</h3>
        <p>Right to work is {labelStatus(profile.rightToWork)}. Evidence files and share codes stay in the agency compliance screen.</p>
        {profile.documents.length === 0 && <p>Nothing uploaded yet.</p>}
        {profile.documents.map((document) => (
          <div className="doc" key={document.id}>
            <div className="grow">
              <b>{documentLabel(document.documentType)}</b>
              <span>{labelStatus(document.status)}{document.expiresOn ? ` · expires ${formatDate(document.expiresOn)}` : ""}</span>
            </div>
            {documentExpiryState(document.expiresOn, today) === "expired" && <span className="pill red">Expired</span>}
          </div>
        ))}
      </div>
    </>
  );
}
