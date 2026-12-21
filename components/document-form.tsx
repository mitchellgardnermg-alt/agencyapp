import { uploadComplianceDocument } from "@/app/agency/actions";
import { qualificationTypes } from "@/lib/domain/qualifications";

export function DocumentForm({ workerId, focus = "all" }: { workerId: number; focus?: "all" | "qualifications" | "compliance" }) {
  const qualifications = focus !== "compliance";
  const compliance = focus !== "qualifications";
  return (
    <form action={uploadComplianceDocument} className="card form">
      <input type="hidden" name="workerId" value={workerId} />
      <h3 className="wide2">{focus === "qualifications" ? "Add a qualification" : focus === "compliance" ? "Right to work" : "Add a document"}</h3>
      <label>Document
        <select name="documentType" defaultValue={focus === "qualifications" ? "food_hygiene_l2" : "right_to_work"}>
          {compliance && <option value="right_to_work">Right to work</option>}
          {qualifications && qualificationTypes.map((item) => <option key={item.type} value={item.type}>{item.label}</option>)}
          {focus === "all" && <option value="other">Other document</option>}
        </select>
      </label>
      <label>File<input name="file" type="file" accept="application/pdf,image/jpeg,image/png" /></label>
      {compliance && <label>Share code<input name="shareCode" placeholder="For a Home Office share code" autoComplete="off" /></label>}
      {compliance && <label>Check date<input name="checkedOn" type="date" /></label>}
      <label>Expiry<input name="expiresOn" type="date" /></label>
      <p className="wide2">
        {focus === "qualifications"
          ? "Food hygiene, a personal licence and first aid need the certificate and an expiry date. Allergen awareness needs the certificate. The agency verifies it before it counts."
          : "Right to work needs a file or a share code, plus the date the check was made. Certificates need a file, and an expiry date where the certificate expires. A scheduler verifies them."}
      </p>
      <div className="modalfoot wide2"><button className="primary" type="submit">Submit document</button></div>
    </form>
  );
}
