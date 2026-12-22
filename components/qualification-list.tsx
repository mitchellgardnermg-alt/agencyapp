import { documentExpiryState } from "@/lib/domain/assignment";
import { currentDocuments, supersededRejected } from "@/lib/domain/document-rows";
import { documentLabel, isQualification, latestByType, qualificationTypes } from "@/lib/domain/qualifications";
import { formatDate, labelStatus } from "@/lib/format";

type Row = { id: number; document_type: string; status: string; expires_on: string | null };

export function QualificationList({ documents, today }: { documents: Row[]; today: string }) {
  const latest = latestByType(
    documents.filter((document) => isQualification(document.document_type)).map((document) => ({ ...document, type: document.document_type })),
  );
  return (
    <div className="card">
      <h3>Qualifications</h3>
      <p>Certificates the agency uses for hospitality and events. The newest upload of each type is shown here.</p>
      {qualificationTypes.map((item) => {
        const document = latest.find((row) => row.type === item.type);
        const expiry = documentExpiryState(document?.expires_on ?? null, today);
        return (
          <div className="doc" key={item.type}>
            <div className="grow">
              <b>{item.label}</b>
              <span>
                {document ? labelStatus(document.status) : "Not added"}
                {document?.expires_on ? ` · expires ${formatDate(document.expires_on)}` : ""}
                {item.expiry === "required" ? "" : " · expiry optional"}
              </span>
            </div>
            {expiry === "expired" && <span className="pill red">Expired</span>}
            {expiry === "soon" && <span className="pill amber">Due soon</span>}
            {!document && <span className="pill">Missing</span>}
          </div>
        );
      })}
    </div>
  );
}

export function DocumentRows({ documents, today }: { documents: Row[]; today: string }) {
  if (documents.length === 0) return <p>Nothing uploaded yet.</p>;
  const current = currentDocuments(documents);
  const earlier = supersededRejected(documents);
  return (
    <>
      {current.map((document) => (
        <div className="doc" key={document.id}>
          <div className="grow">
            <b>{documentLabel(document.document_type)}</b>
            <span>{labelStatus(document.status)}{document.expires_on ? ` · expires ${formatDate(document.expires_on)}` : ""}</span>
          </div>
          {documentExpiryState(document.expires_on, today) === "expired" && <span className="pill red">Expired</span>}
        </div>
      ))}
      {earlier.length > 0 && (
        <details className="earlierdocs">
          <summary>Earlier rejected uploads ({earlier.length})</summary>
          {earlier.map((document) => (
            <div className="doc muted" key={document.id}>
              <div className="grow">
                <b>{documentLabel(document.document_type)}</b>
                <span>{labelStatus(document.status)}{document.expires_on ? ` · expires ${formatDate(document.expires_on)}` : ""}</span>
              </div>
            </div>
          ))}
        </details>
      )}
    </>
  );
}
