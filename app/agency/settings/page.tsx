import { createRole, saveRoleRates } from "@/app/agency/actions";
import { inviteStaff, openBillingPortal, setClockPhoto, setDropoutCutoff, startCheckout, updateBranding } from "@/app/agency/account-actions";
import { Flash } from "@/components/flash";
import { formatDate } from "@/lib/format";
import { PLANS, priceIdForPlan, agencyAccess } from "@/lib/domain/plans";
import { ADMIN_ROLES, requireRole, STAFF_ROLES } from "@/lib/session";
import { must } from "@/lib/errors";

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string }> }) {
  const params = await searchParams;
  const session = await requireRole(STAFF_ROLES);
  const [{ data: agency }, { data: profile }, { data: roles }, { count: seats }] = await Promise.all([
    must(session.supabase.from("agencies").select("name, display_name, email_from_name, brand_color, timezone, currency, vat_rate, address, vat_number, dropout_cutoff_hours, require_clock_photo, billing_status, billing_plan, trial_ends_at, billing_alert, current_period_end").eq("id", session.membership.agency_id).single()),
    must(session.supabase.from("profiles").select("full_name, email").eq("id", session.user.id).single()),
    must(session.supabase.from("job_roles").select("id, name, active, default_pay_rate, default_charge_rate").eq("agency_id", session.membership.agency_id).order("name")),
    must(session.supabase.from("agency_memberships").select("id", { count: "exact", head: true }).eq("agency_id", session.membership.agency_id).eq("status", "active").in("role", ["owner", "admin", "scheduler", "finance"])),
  ]);
  const canEdit = (ADMIN_ROLES as readonly string[]).includes(session.membership.role);
  const isOwner = session.membership.role === "owner";
  const access = agencyAccess({ status: agency?.billing_status, plan: agency?.billing_plan, trialEndsAt: agency?.trial_ends_at });
  const trialLabel = formatDate(agency?.trial_ends_at);

  return (
    <>
      <Flash error={params.error} notice={params.notice} />
      <div className="card">
        <h2>{agency?.display_name || agency?.name}</h2>
        <p>{profile?.full_name} · {profile?.email}</p>
        <p>{session.membership.role} · {agency?.timezone} · {agency?.currency} · VAT {agency?.vat_rate}%</p>
        <p>Billing is {agency?.billing_status}{agency?.billing_plan ? ` on ${agency.billing_plan}` : ""}{trialLabel ? ` · trial ends ${trialLabel}` : ""}. Recruiter seats in use: {seats ?? 0}{access.plan ? ` of ${access.limits.recruiterSeats}` : ""}.</p>
        {agency?.billing_alert && <p className="form-error">{agency.billing_alert}</p>}
      </div>

      {isOwner && (
        <div className="card">
          <h3>Subscription</h3>
          <p>Prices are in pounds and include a 14-day trial from the day the agency was created. Checkout and the billing portal use Stripe. Card details stay with Stripe.</p>
          <div className="planrow">
            {Object.values(PLANS).map((plan) => (
              <form key={plan.id} action={startCheckout} className="plancard">
                <input type="hidden" name="plan" value={plan.id} />
                <b>{plan.name}</b>
                <strong>{new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP", maximumFractionDigits: 0 }).format(plan.pricePence / 100)}</strong>
                <span>per month</span>
                <span>{plan.activeWorkers} active workers</span>
                <span>{plan.recruiterSeats} recruiter seats</span>
                <button className="primary" type="submit" disabled={!priceIdForPlan(plan.id)}>Choose {plan.name}</button>
              </form>
            ))}
          </div>
          {!priceIdForPlan("starter") && <p>Billing not set up yet.</p>}
          <form action={openBillingPortal}><button className="secondary" type="submit">Open billing portal</button></form>
        </div>
      )}

      {canEdit && (
        <form action={updateBranding} className="card form">
          <h3 className="wide2">Branding</h3>
          <label>Display name<input name="displayName" required defaultValue={agency?.display_name || agency?.name || ""} /></label>
          <label>Email sender name<input name="emailFromName" required defaultValue={agency?.email_from_name || agency?.display_name || agency?.name || ""} /></label>
          <label>Brand colour<input name="brandColor" type="color" defaultValue={agency?.brand_color || "#2563eb"} /></label>
          <label>Logo<input name="logo" type="file" accept="image/png,image/jpeg,image/webp" /></label>
          <label className="wide2">Invoice address<textarea name="address" defaultValue={agency?.address || ""} placeholder="Printed on client invoices" /></label>
          <label>VAT number<input name="vatNumber" defaultValue={agency?.vat_number || ""} placeholder="GB123456789" /></label>
          <div className="modalfoot wide2"><button className="primary" type="submit">Save branding</button></div>
        </form>
      )}

      {canEdit && (
        <form action={inviteStaff} className="card form">
          <h3 className="wide2">Invite staff</h3>
          <p className="wide2">Admins manage the agency. Schedulers book shifts, hire workers and check documents. Finance locks timesheets, raises invoices and downloads payroll. Workers and clients are invited from People and Clients.</p>
          <label>Email<input name="email" type="email" required /></label>
          <label>Role
            <select name="role" defaultValue="scheduler">
              <option value="scheduler">Scheduler</option>
              <option value="finance">Finance</option>
              <option value="admin">Admin</option>
            </select>
          </label>
          <div className="modalfoot wide2"><button className="primary" type="submit">Send invite</button></div>
        </form>
      )}

      {canEdit && (
        <form action={setClockPhoto} className="card form">
          <h3 className="wide2">Clock-in photo</h3>
          <p className="wide2">When this is on, a worker must take a photo before clocking in. The photo is stored privately for this agency.</p>
          <label>Required
            <select name="required" defaultValue={agency?.require_clock_photo ? "yes" : "no"}>
              <option value="no">No</option>
              <option value="yes">Yes</option>
            </select>
          </label>
          <div className="modalfoot"><button className="primary" type="submit">Save photo setting</button></div>
        </form>
      )}

      {canEdit && (
        <form action={setDropoutCutoff} className="card form">
          <h3 className="wide2">Drop-out cut-off</h3>
          <p className="wide2">A worker can leave an accepted shift before it starts. If they do so inside this many hours, the drop is flagged and their reliability score falls by 5. Use 0 to flag none.</p>
          <label>Hours<input name="hours" type="number" min={0} max={72} required defaultValue={agency?.dropout_cutoff_hours ?? 12} /></label>
          <div className="modalfoot"><button className="primary" type="submit">Save cut-off</button></div>
        </form>
      )}

      <div className="card">
        <h3>Job roles</h3>
        {(roles ?? []).map((role) => (
          <form action={saveRoleRates} className="form" key={role.id}>
            <input type="hidden" name="roleId" value={role.id} />
            <p><b>{role.name}</b>{role.active ? "" : " · inactive"}</p>
            {canEdit && (
              <>
                <label>Default pay (£/hour)<input name="payRate" type="number" min={0} step="0.25" defaultValue={role.default_pay_rate ?? ""} /></label>
                <label>Default charge (£/hour)<input name="chargeRate" type="number" min={0} step="0.25" defaultValue={role.default_charge_rate ?? ""} /></label>
                <div className="modalfoot"><button className="secondary" type="submit">Save rates</button></div>
              </>
            )}
            {!canEdit && <p>{role.default_pay_rate == null ? "No default pay" : `Pay £${Number(role.default_pay_rate).toFixed(2)}`} · {role.default_charge_rate == null ? "no default charge" : `charge £${Number(role.default_charge_rate).toFixed(2)}`}</p>}
          </form>
        ))}
        {canEdit && (
          <form action={createRole} className="form">
            <label>New role<input name="name" required /></label>
            <label>Description<input name="description" /></label>
            <div className="modalfoot"><button className="primary" type="submit">Add role</button></div>
          </form>
        )}
      </div>
      {canEdit && <p><a href="/agency/privacy">Privacy requests and worker deletion</a> · <a href="/dpa">Data processing terms</a></p>}
    </>
  );
}
