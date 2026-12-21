import { markNotificationsRead } from "@/app/notifications/actions";
import { Flash } from "@/components/flash";
import { formatWhen } from "@/lib/format";

export type NotificationRow = {
  id: number;
  title: string;
  body: string;
  action_url: string | null;
  read_at: string | null;
  created_at: string;
};

export function NotificationList({
  rows,
  timeZone,
  next,
  error,
  notice,
}: {
  rows: NotificationRow[];
  timeZone: string;
  next: string;
  error?: string;
  notice?: string;
}) {
  const unread = rows.some((row) => !row.read_at);
  return (
    <>
      <Flash error={error} notice={notice} />
      <div className="intro notifhead">
        <div>
          <h2>Notifications</h2>
          <p>Offers, cancellations, drop-outs, approvals and invoices appear here. Nothing is emailed or texted from this list.</p>
        </div>
        {unread && (
          <form action={markNotificationsRead}>
            <input type="hidden" name="next" value={next} />
            <button className="secondary mark-all" type="submit">Mark all read</button>
          </form>
        )}
      </div>
      <div className="card">
        {rows.length === 0 && <p>No notifications yet. Offers, applications and missed check-ins will land here.</p>}
        {rows.map((row) => (
          <div className={`clientrow${row.read_at ? "" : " unread"}`} key={row.id}>
            <div className="grow">
              <b>{row.title}</b>
              <span>{row.body}</span>
              <span>{formatWhen(row.created_at, timeZone)}{row.read_at ? "" : " · Unread"}</span>
            </div>
            {row.action_url && <a href={row.action_url}>Open</a>}
            {!row.read_at && (
              <form action={markNotificationsRead}>
                <input type="hidden" name="next" value={next} />
                <input type="hidden" name="id" value={row.id} />
                <button className="rowbtn" type="submit">Mark read</button>
              </form>
            )}
          </div>
        ))}
      </div>
    </>
  );
}
