import Link from "next/link";
import { signOut } from "@/app/auth/login/actions";
import { loadCreatorDirectory, requireCreator } from "@/lib/platform/preview";
import { labelStatus } from "@/lib/format";

export const dynamic = "force-dynamic";

const STAFF = new Set(["owner", "admin", "scheduler", "finance"]);

export default async function CreatorHome() {
  const session = await requireCreator();
  const directory = await loadCreatorDirectory();
  const deskAgencyId = session.membership && STAFF.has(session.membership.role) ? session.membership.agency_id : null;

  return (
    <div className="creatorhome">
      <div className="creatortop">
        <div>
          <p className="eyebrow">CREATOR</p>
          <h1>Test account workspace</h1>
          <p>Open the worker and client test accounts with a complete demo lifecycle. Real accounts never appear in this creator view.</p>
        </div>
        <form action={signOut}><button className="secondary" type="submit">Sign out</button></form>
      </div>
      {directory.error && <p className="form-error">{directory.error}</p>}
      {!directory.error && directory.agencies.length === 0 && (
        <div className="card"><p>No test accounts were found. Test identities need a +worker, +client or +test email tag, or a .test email domain.</p></div>
      )}
      {directory.agencies.map((agency) => (
        <section className="card" key={agency.id}>
          <h2>{agency.name}</h2>
          {deskAgencyId === agency.id ? (
            <p><Link className="primary" href="/agency/dashboard">Open agency desk</Link></p>
          ) : (
            <p>The test portals below are safe read-only views of the live test data.</p>
          )}
          <h3>Workers</h3>
          {agency.workers.length === 0 && <p>No workers yet. The worker portal stays empty until someone is on the books.</p>}
          {agency.workers.map((worker) => (
            <Link className="creatorperson" key={worker.id} href={`/creator/worker/${worker.id}`}>
              <span><b>{worker.name}</b><small>Worker test account</small></span>
              <span className="pill">{labelStatus(worker.status)}</span>
            </Link>
          ))}
          <h3>Clients</h3>
          {agency.clients.length === 0 && <p>No clients yet. The client portal stays empty until a venue is added.</p>}
          {agency.clients.map((client) => (
            <Link className="creatorperson" key={client.id} href={`/creator/client/${client.id}`}>
              <span><b>{client.name}</b><small>Client test account</small></span>
              <span className="pill">{labelStatus(client.status)}</span>
            </Link>
          ))}
        </section>
      ))}
    </div>
  );
}
