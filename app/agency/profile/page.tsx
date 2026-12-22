import { updateAgencyProfile } from "@/app/agency/account-actions";
import { Completeness } from "@/components/completeness";
import { FieldError, ProfileForm, SaveButton } from "@/components/profile-form";
import { Flash } from "@/components/flash";
import { agencyCompleteness } from "@/lib/domain/profile";
import { ADMIN_ROLES, requireRole, STAFF_ROLES } from "@/lib/session";
import { missingDatabaseChange, must } from "@/lib/errors";

export default async function AgencyProfilePage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string }> }) {
  const params = await searchParams;
  const session = await requireRole(STAFF_ROLES);
  const fullAgency = await session.supabase.from("agencies").select("name, display_name, phone, contact_email, address, vat_number, logo_path, email_from_name").eq("id", session.membership.agency_id).single();
  const { data: agency } = fullAgency.error && missingDatabaseChange(fullAgency.error)
    ? await must(session.supabase.from("agencies").select("name, display_name, address, vat_number, logo_path, email_from_name").eq("id", session.membership.agency_id).single())
    : await must(Promise.resolve(fullAgency));
  let logoUrl: string | null = null;
  if (agency?.logo_path) {
    const signed = await session.supabase.storage.from("agency-logos").createSignedUrl(agency.logo_path, 60 * 60);
    logoUrl = signed.data?.signedUrl ?? null;
  }
  const canEdit = (ADMIN_ROLES as readonly string[]).includes(session.membership.role);
  const agencyPhone = agency && "phone" in agency && typeof agency.phone === "string" ? agency.phone : "";
  const agencyEmail = agency && "contact_email" in agency && typeof agency.contact_email === "string" ? agency.contact_email : "";
  const score = agencyCompleteness({
    legalName: agency?.name ?? "",
    displayName: agency?.display_name ?? "",
    phone: agencyPhone,
    email: agencyEmail,
    address: agency?.address ?? "",
    hasLogo: Boolean(agency?.logo_path),
  });

  return (
    <>
      <Flash error={params.error} notice={params.notice} />
      <div className="intro">
        <div>
          <h2>Agency profile</h2>
          <p>This is the company clients and workers see. Colour and the email sender name stay in Settings.</p>
        </div>
      </div>
      <Completeness score={score} />
      <div className="card photobox logobox">
        {logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={logoUrl} alt="Agency logo" />
        ) : (
          <i className="avatar">{(agency?.display_name || agency?.name || "A").slice(0, 1).toUpperCase()}</i>
        )}
        <div>
          <p className="logolabel">Agency logo</p>
          <b>{agency?.display_name || agency?.name}</b>
          <p>{logoUrl ? "Shown to workers and clients." : "No logo uploaded yet."} {agencyEmail || "No contact email yet"}{agencyPhone ? ` · ${agencyPhone}` : ""}</p>
        </div>
      </div>
      {canEdit ? (
        <ProfileForm action={updateAgencyProfile}>
          <label>Legal name
            <input name="legalName" required minLength={2} maxLength={120} defaultValue={agency?.name ?? ""} />
            <FieldError name="legalName" />
          </label>
          <label>Name people see
            <input name="displayName" required minLength={2} maxLength={80} defaultValue={agency?.display_name || agency?.name || ""} />
            <FieldError name="displayName" />
          </label>
          <label>Phone
            <input name="phone" maxLength={30} defaultValue={agencyPhone} autoComplete="tel" inputMode="tel" />
            <FieldError name="phone" />
          </label>
          <label>Contact email
            <input name="email" type="email" maxLength={160} defaultValue={agencyEmail} autoComplete="email" />
            <FieldError name="email" />
          </label>
          <label className="wide2">Address
            <textarea name="address" maxLength={240} defaultValue={agency?.address ?? ""} placeholder="Printed on client invoices" />
            <FieldError name="address" />
          </label>
          <label>VAT number
            <input name="vatNumber" maxLength={40} defaultValue={agency?.vat_number ?? ""} placeholder="GB123456789" />
            <FieldError name="vatNumber" />
          </label>
          <label>Logo
            <input name="logo" type="file" accept="image/png,image/jpeg,image/webp" />
          </label>
          {logoUrl && (
            <label className="checkline">
              <input type="checkbox" name="clearLogo" value="yes" />
              Remove the current logo
            </label>
          )}
          <div className="modalfoot wide2"><SaveButton>Save profile</SaveButton></div>
        </ProfileForm>
      ) : (
        <div className="card">
          <p>{agency?.name}</p>
          <p>{agency?.address || "No address yet."}</p>
          <p>{agency?.vat_number ? `VAT ${agency.vat_number}` : "No VAT number yet."}</p>
          <p>Only an owner or admin can edit this profile.</p>
        </div>
      )}
    </>
  );
}
