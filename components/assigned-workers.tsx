import { labelStatus } from "@/lib/format";
import type { ClientAssignedWorker } from "@/lib/client-workers";

export function AssignedWorkers({ workers }: { workers: Array<string | ClientAssignedWorker> }) {
  if (workers.length === 0) return <span>Nobody assigned yet</span>;
  return (
    <div>
      {workers.map((worker, index) => {
        if (typeof worker === "string") return <span key={`${worker}-${index}`}>{worker}</span>;
        return (
          <div className="assignedworker" key={`${worker.name}-${index}`}>
            {worker.photoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={worker.photoUrl} alt="" />
            ) : (
              <i>{worker.name.slice(0, 1).toUpperCase()}</i>
            )}
            <div className="grow">
              <b>{worker.name}</b>
              <span>{worker.role}{worker.phone ? ` · ${worker.phone}` : ""}</span>
              <span>Right to work {labelStatus(worker.rightToWork)} · Food hygiene {labelStatus(worker.foodHygiene)}</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}
