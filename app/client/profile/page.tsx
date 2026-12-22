import { updateClientProfile } from "@/app/client/actions";
import { Completeness } from "@/components/completeness";
import { FieldError, ProfileForm, SaveButton } from "@/components/profile-form";
import { Flash } from "@/components/flash";
import { addressComplete, clientCompleteness, textField } from "@/lib/domain/profile";
import { requireRole } from "@/lib/session";
import { missingDatabaseChange, must } from "@/lib/errors";

export default async function ClientProfilePage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string }> }) {
  const params = await searchParams;
  const session = await requireRole(["client"]);
  const clientId = session.membership.client_id;
  if (!clientId) return <p className="form-error">This sign-in is not linked to a client record yet.</p>;
  const fullClient = await session.supabase.from("clients").select("company_name, main_contact_name, email, phone, address, billing_address, payment_terms_days").eq("id", clientId).maybeSingle();
  const { data: client } = fullClient.error && missingDatabaseChange(fullClient.error)
    ? await must(session.supabase.from("clients").select("company_name, main_contact_name, email, phone, billing_address, payment_terms_days").eq("id", clientId).maybeSingle())
    : await must(Promise.resolve(fullClient));
  const companyAddress = client && "address" in client ? client.address : null;
  const billingSame = addressComplete(companyAddress) && addressComplete(client?.billing_address)
    && textField(companyAddress, "line1") === textField(client?.billing_address, "line1")
    && textField(companyAddress, "postcode") === textField(client?.billing_address, "postcode");
  const score = clientCompleteness({
    company: client?.company_name ?? "",
    line1: textField(companyAddress, "line1"),
    city: textField(companyAddress, "city"),
    postcode: textField(companyAddress, "postcode"),
    contact: client?.main_contact_name ?? "",
    phone: client?.phone ?? "",
    email: client?.email ?? "",
    billingComplete: addressComplete(client?.billing_address),
  });

  return (
    <>
      <Flash error={params.error} notice={params.notice} />
      <div className="intro"><div><h2>Company profile</h2><p>The address here is your company. Each venue keeps its own address for shifts.</p></div></div>
      <Completeness score={score} />
      <ProfileForm action={updateClientProfile}>
        <h3 className="wide2">Company</h3>
        <label className="wide2">Company name
          <input name="company" required minLength={2} maxLength={160} defaultValue={client?.company_name ?? ""} />
          <FieldError name="company" />
        </label>
        <label className="wide2">Company address
          <input name="line1" maxLength={160} defaultValue={textField(companyAddress, "line1")} autoComplete="address-line1" />
          <FieldError name="line1" />
        </label>
        <label>City
          <input name="city" maxLength={80} defaultValue={textField(companyAddress, "city")} autoComplete="address-level2" />
          <FieldError name="city" />
        </label>
        <label>Postcode
          <input name="postcode" maxLength={12} defaultValue={textField(companyAddress, "postcode")} autoComplete="postal-code" />
          <FieldError name="postcode" />
        </label>
        <h3 className="wide2">Main contact</h3>
        <label>Contact name
          <input name="contact" required minLength={2} maxLength={120} defaultValue={client?.main_contact_name ?? ""} autoComplete="name" />
          <FieldError name="contact" />
        </label>
        <label>Phone
          <input name="phone" maxLength={30} defaultValue={client?.phone ?? ""} autoComplete="tel" inputMode="tel" />
          <FieldError name="phone" />
        </label>
        <label className="wide2">Email
          <input name="email" type="email" required defaultValue={client?.email ?? ""} autoComplete="email" />
          <FieldError name="email" />
        </label>
        <h3 className="wide2">Billing address</h3>
        <p className="wide2">Invoices use this address. Payment terms are {client?.payment_terms_days ?? 30} days and are set by the agency.</p>
        <label className="checkline wide2">
          <input type="checkbox" name="billingSame" defaultChecked={billingSame} />
          <span>Billing address is the same as the company address</span>
        </label>
        <label className="wide2">Billing address
          <input name="billingLine1" maxLength={160} defaultValue={textField(client?.billing_address, "line1")} />
          <FieldError name="billingLine1" />
        </label>
        <label>Billing city
          <input name="billingCity" maxLength={80} defaultValue={textField(client?.billing_address, "city")} />
          <FieldError name="billingCity" />
        </label>
        <label>Billing postcode
          <input name="billingPostcode" maxLength={12} defaultValue={textField(client?.billing_address, "postcode")} />
          <FieldError name="billingPostcode" />
        </label>
        <div className="modalfoot wide2"><SaveButton>Save profile</SaveButton></div>
      </ProfileForm>
    </>
  );
}
