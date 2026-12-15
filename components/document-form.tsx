import { uploadComplianceDocument } from "@/app/agency/actions";

export function DocumentForm({ workerId }: { workerId: number }) {
  return (
    <form action={uploadComplianceDocument} className="card form">
      <input type="hidden" name="workerId" value={workerId} />
      <label>Document
        <select name="documentType" defaultValue="right_to_work">
          <option value="right_to_work">Right to work</option>
          <option value="food_hygiene_l2">Level 2 food hygiene</option>
        </select>
      </label>
      <label>File<input name="file" type="file" accept="application/pdf,image/jpeg,image/png" /></label>
      <label>Share code<input name="shareCode" placeholder="For a Home Office share code" autoComplete="off" /></label>
      <label>Check date<input name="checkedOn" type="date" /></label>
      <label>Expiry<input name="expiresOn" type="date" /></label>
      <p>Right to work needs a file or a share code, plus the date the check was made. Food hygiene needs the certificate and an expiry date. A scheduler verifies it before the worker can be assigned.</p>
      <div className="modalfoot"><button className="primary" type="submit">Submit document</button></div>
    </form>
  );
}
