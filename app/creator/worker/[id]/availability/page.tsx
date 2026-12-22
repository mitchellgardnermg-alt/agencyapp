import { formatWhen } from "@/lib/format";
import { openWorkerFrame, workerWindows } from "@/lib/platform/preview";

export const dynamic = "force-dynamic";

export default async function WorkerPreviewAvailability({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const frame = await openWorkerFrame(id);
  if (frame.status !== "ok") return null;
  const windows = await workerWindows(frame.worker.id);
  return (
    <>
      <div className="intro"><div><h2>Availability</h2><p>You are only offered or assigned a shift when an available window covers it, and you have not marked that time unavailable.</p></div></div>
      <div className="card">
        {windows.length === 0 && <p>No windows yet. A blank calendar means you cannot be assigned.</p>}
        {windows.map((window) => (
          <div className="clientrow" key={window.id}>
            <div className="grow">
              <b>{window.kind === "available" ? "Available" : "Unavailable"}</b>
              <span>{formatWhen(window.startsAt, frame.worker.timeZone)} – {formatWhen(window.endsAt, frame.worker.timeZone)}{window.notes ? ` · ${window.notes}` : ""}</span>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
