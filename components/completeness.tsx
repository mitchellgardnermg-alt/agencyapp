import type { Completeness as CompletenessScore } from "@/lib/domain/profile";

export function Completeness({ score }: { score: CompletenessScore }) {
  return (
    <div className="card completeness">
      <b>Profile {score.filled} of {score.total}</b>
      <div className="bar" role="meter" aria-valuenow={score.percent} aria-valuemin={0} aria-valuemax={100} aria-label="Profile completeness">
        <i style={{ width: `${score.percent}%` }} />
      </div>
      {score.missing.length > 0 ? <p>Still to add: {score.missing.join(", ")}.</p> : <p>The details for this account are filled in.</p>}
    </div>
  );
}
