import Link from "next/link";
import { createWorker } from "@/app/agency/actions";
import { Flash } from "@/components/flash";
import { signedAvatarMap } from "@/lib/avatars";
import { formatPounds, labelStatus } from "@/lib/format";
import { one } from "@/lib/rows";
import { requireRole, SCHEDULER_ROLES, STAFF_ROLES } from "@/lib/session";
import { must } from "@/lib/errors";

export default async function PeoplePage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string }> }) {
  const params = await searchParams;
  const session = await requireRole(STAFF_ROLES);
  const agencyId = session.membership.agency_id;
  const [workers, roles] = await Promise.all([
    must(session.supabase.from("workers").select("id, display_name, email, status, right_to_work_status, employee_number, profiles(avatar_path), worker_roles(pay_rate, job_roles(name))").eq("agency_id", agencyId).order("display_name")),
    must(session.supabase.from("job_roles").select("id, name").eq("agency_id", agencyId).eq("active", true).order("name")),
  ]);
  const canAdd = (SCHEDULER_ROLES as readonly string[]).includes(session.membership.role);
  const rows = workers.data ?? [];
  const photos = await signedAvatarMap(session.supabase, rows.map((worker) => one(worker.profiles)?.avatar_path));

  return (
    <>
      <Flash error={params.error} notice={params.notice} />
      <div className="intro"><div><h2>People</h2><p>Workers are real records. A sign-in link is emailed when you add them. They cannot be assigned until right to work and food hygiene are verified.</p></div></div>
      {canAdd && (
        <form action={createWorker} className="card form">
          <label>Name<input name="name" required placeholder="Jamie Patel" /></label>
          <label>Email<input name="email" type="email" required /></label>
          <label>Phone<input name="phone" maxLength={30} inputMode="tel" autoComplete="tel" /></label>
          <label>Location<input name="location" placeholder="Southwark" /></label>
          <label>Role
            <select name="roleId" required>
              {(roles.data ?? []).map((role) => <option key={role.id} value={role.id}>{role.name}</option>)}
            </select>
          </label>
          <label>Pay rate (£/hour)<input name="payRate" type="number" min={0} step="0.25" defaultValue={12.5} required /></label>
          <div className="modalfoot"><button className="primary" type="submit">Add worker and email sign-in link</button></div>
        </form>
      )}
      <div className="card table desktop-records">
        <table>
          <thead><tr><th>Worker</th><th>Role</th><th>Pay</th><th>Right to work</th><th>Status</th></tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={5}><b>No workers yet</b><span>Add the first person above.</span></td></tr>}
            {rows.map((worker) => {
              const role = worker.worker_roles?.[0];
              const photo = photos.get(one(worker.profiles)?.avatar_path ?? "");
              return (
                <tr key={worker.id}>
                  <td>
                    <Link className="nameline" href={`/agency/people/${worker.id}`}>
                      {photo ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={photo} alt="" />
                      ) : null}
                      <span><b>{worker.display_name}</b><span>{worker.email}</span></span>
                    </Link>
                  </td>
                  <td>{one(role?.job_roles)?.name ?? "No role"}</td>
                  <td>{role ? `${formatPounds(Number(role.pay_rate))}/hr` : "—"}</td>
                  <td><span className="pill">{labelStatus(worker.right_to_work_status)}</span></td>
                  <td>{labelStatus(worker.status)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="recordcards">
        {rows.length === 0 && <div className="card"><p>No workers yet. Add the first person above.</p></div>}
        {rows.map((worker) => {
          const role = worker.worker_roles?.[0];
          const photo = photos.get(one(worker.profiles)?.avatar_path ?? "");
          return (
            <Link className="card bookingcard" href={`/agency/people/${worker.id}`} key={worker.id}>
              <div className="nameline">
                {photo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={photo} alt="" />
                ) : null}
                <span><b>{worker.display_name}</b></span>
              </div>
              <span>{worker.email || "No email"} · {one(role?.job_roles)?.name ?? "No role"}</span>
              <span>{role ? `${formatPounds(Number(role.pay_rate))}/hr` : "No pay rate"} · {labelStatus(worker.status)}</span>
              <span className="pill">{labelStatus(worker.right_to_work_status)}</span>
            </Link>
          );
        })}
      </div>
    </>
  );
}
