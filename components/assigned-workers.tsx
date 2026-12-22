import { labelStatus, formatDate } from "@/lib/format";
import { clientShiftProgress } from "@/lib/domain/client-progress";
import { documentLabel } from "@/lib/domain/qualifications";
import type { ClientAssignedWorker } from "@/lib/client-workers";

export function AssignedWorkers({
  workers,
  startsAt,
  endsAt,
}: {
  workers: Array<string | ClientAssignedWorker>;
  startsAt?: string;
  endsAt?: string;
}) {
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
              {startsAt && endsAt && (
                <span className="pill">{clientShiftProgress({
                  startsAt,
                  endsAt,
                  attendanceStatus: worker.attendanceStatus,
                  clockedInAt: worker.clockedInAt,
                  clockedOutAt: worker.clockedOutAt,
                  noShow: worker.noShow,
                }, new Date())}</span>
              )}
              <span>Right to work {labelStatus(worker.rightToWork)} · Food hygiene {labelStatus(worker.foodHygiene)}</span>
              {(worker.qualifications ?? []).map((item) => (
                <span key={item.type}>{documentLabel(item.type)} {labelStatus(item.status)}{item.expiresOn ? ` · expires ${formatDate(item.expiresOn)}` : ""}</span>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}
