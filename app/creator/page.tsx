import Link from "next/link";
import { signOut } from "@/app/auth/login/actions";
import { enterCreatorTestAccount } from "@/app/creator/actions";
import { loadCreatorDirectory, requireCreator } from "@/lib/platform/preview";
import { labelStatus } from "@/lib/format";

export const dynamic = "force-dynamic";

const STAFF = new Set(["owner", "admin", "scheduler", "finance"]);

export default async function CreatorHome({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const query = await searchParams;
  const session = await requireCreator();
  const directory = await loadCreatorDirectory();
  const deskAgencyId = session.membership && STAFF.has(session.membership.role) ? session.membership.agency_id : null;

  return (
    <div className="creatorhome">
      <div className="creatortop">
        <div>
          <p className="eyebrow">CREATOR</p>
          <h1>Test account workspace</h1>
          <p>Enter a real test session and use every worker or client feature exactly as that account would. Real accounts never appear here.</p>
        </div>
        <form action={signOut}><button className="secondary" type="submit">Sign out</button></form>
      </div>
      {directory.error && <p className="form-error">{directory.error}</p>}
      {query.error && <p className="form-error">{query.error}</p>}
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
            <form className="creatorperson creatoraccount" key={worker.id} action={enterCreatorTestAccount}>
              <input type="hidden" name="kind" value="worker" />
              <input type="hidden" name="id" value={worker.id} />
              <span><b>{worker.name}</b><small>Worker test account</small></span>
              <span className="pill">{labelStatus(worker.status)}</span>
              <button className="primary" type="submit">Enter worker app</button>
            </form>
          ))}
          <h3>Clients</h3>
          {agency.clients.length === 0 && <p>No clients yet. The client portal stays empty until a venue is added.</p>}
          {agency.clients.map((client) => (
            <form className="creatorperson creatoraccount" key={client.id} action={enterCreatorTestAccount}>
              <input type="hidden" name="kind" value="client" />
              <input type="hidden" name="id" value={client.id} />
              <span><b>{client.name}</b><small>Client test account</small></span>
              <span className="pill">{labelStatus(client.status)}</span>
              <button className="primary" type="submit">Enter client app</button>
            </form>
          ))}
        </section>
      ))}
    </div>
  );
}
