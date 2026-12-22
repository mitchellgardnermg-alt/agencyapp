import Link from "next/link";
import { Flash } from "@/components/flash";
import { auditActionQuery } from "@/lib/audit-filter";
import { addDays, zonedWallTimeToUtc } from "@/lib/dates";
import { pageOffset } from "@/lib/domain/booking-window";
import { formatWhen, labelStatus } from "@/lib/format";
import { one } from "@/lib/rows";
import { ADMIN_ROLES, requireRole } from "@/lib/session";
import { must } from "@/lib/errors";

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const PAGE_SIZE = 100;

export default async function AuditPage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string; action?: string; entity?: string; from?: string; to?: string; page?: string }> }) {
  const params = await searchParams;
  const session = await requireRole(ADMIN_ROLES);
  const { data: agency } = await must(session.supabase.from("agencies").select("timezone").eq("id", session.membership.agency_id).single());
  const timeZone = agency?.timezone || "Europe/London";
  const typedAction = (params.action ?? "").trim().slice(0, 40);
  const action = auditActionQuery(params.action);
  const entity = (params.entity ?? "").trim().slice(0, 40);
  const from = params.from && DAY.test(params.from) ? params.from : "";
  const to = params.to && DAY.test(params.to) ? params.to : "";
  const paging = pageOffset(params.page, PAGE_SIZE);
  let query = session.supabase
    .from("audit_logs")
    .select("id, created_at, action, entity_type, entity_id, new_data, profiles(full_name)", { count: "exact" })
    .eq("agency_id", session.membership.agency_id)
    .order("created_at", { ascending: false });
  if (action) query = query.ilike("action", action);
  if (entity) query = query.eq("entity_type", entity);
  if (from) query = query.gte("created_at", zonedWallTimeToUtc(from, "00:00", timeZone).toISOString());
  if (to) query = query.lt("created_at", zonedWallTimeToUtc(addDays(to, 1), "00:00", timeZone).toISOString());
  const { data: rows, count } = await must(query.range(paging.from, paging.to));
  const total = count ?? (rows ?? []).length;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const href = (page: number) => {
    const query = new URLSearchParams();
    if (typedAction) query.set("action", typedAction);
    if (entity) query.set("entity", entity);
    if (from) query.set("from", from);
    if (to) query.set("to", to);
    if (page > 1) query.set("page", String(page));
    const text = query.toString();
    return text ? `/agency/audit?${text}` : "/agency/audit";
  };

  return (
    <>
      <Flash error={params.error} notice={params.notice} />
      <div className="intro">
        <div>
          <h2>Audit log</h2>
          <p>Changes for this agency, {PAGE_SIZE} at a time. Times use {timeZone}. Search an action by its stored name or the label on the row, such as clock_in or clock in.</p>
        </div>
      </div>
      <form className="card form" method="get">
        <label>Action<input name="action" defaultValue={typedAction} placeholder="clock in" /></label>
        <label>Record<input name="entity" defaultValue={entity} placeholder="booking" /></label>
        <label>From<input name="from" type="date" defaultValue={from} /></label>
        <label>To<input name="to" type="date" defaultValue={to} /></label>
        <div className="modalfoot"><button className="secondary" type="submit">Filter</button></div>
      </form>
      <div className="card">
        {(rows ?? []).length === 0 && <p>No matching audit rows.</p>}
        {(rows ?? []).map((row) => (
          <div className="clientrow" key={row.id}>
            <div className="grow">
              <b>{labelStatus(row.action)} · {row.entity_type} {row.entity_id ?? ""}</b>
              <span>{formatWhen(row.created_at, timeZone)} · {one(row.profiles)?.full_name ?? "System"} · {row.action}</span>
            </div>
          </div>
        ))}
      </div>
      {pages > 1 && (
        <div className="pager">
          {paging.page > 1 && <Link className="secondary" href={href(paging.page - 1)}>Previous</Link>}
          <span>Page {paging.page} of {pages}</span>
          {paging.page < pages && <Link className="secondary" href={href(paging.page + 1)}>Next</Link>}
        </div>
      )}
    </>
  );
}
