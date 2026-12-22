import { labelStatus } from "@/lib/format";
import { clientProfile, openClientFrame } from "@/lib/platform/preview";

export const dynamic = "force-dynamic";

export default async function ClientPreviewProfile({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const frame = await openClientFrame(id);
  if (frame.status !== "ok") return null;
  const profile = await clientProfile(frame.client.id);
  if (!profile) return <p className="form-error">This test client record could not be read.</p>;
  return (
    <>
      <div className="intro"><div><h2>{profile.name}</h2><p>Test client account · {labelStatus(profile.status)}</p></div></div>
      <div className="card">
        <h3>Contact details</h3>
        <p>{profile.contact || "No main contact"}</p>
        <p>{profile.email || "No email"}{profile.phone ? ` · ${profile.phone}` : ""}</p>
      </div>
      <div className="card">
        <h3>Venues</h3>
        {profile.venues.length === 0 && <p>No venues yet.</p>}
        {profile.venues.map((venue) => (
          <div className="clientrow" key={venue.id}>
            <div className="grow"><b>{venue.name}</b><span>{venue.address || "No address"}</span></div>
          </div>
        ))}
      </div>
    </>
  );
}
