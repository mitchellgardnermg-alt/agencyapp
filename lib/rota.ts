export type RotaShift = {
  id: number;
  startsAt: string;
  endsAt: string;
  needed: number;
  filled: number;
  workerIds: number[];
};

export function staffingLabel(shift: Pick<RotaShift, "needed" | "filled">): "Filled" | "Unfilled" | "Part-filled" {
  if (shift.filled <= 0) return "Unfilled";
  if (shift.filled >= shift.needed) return "Filled";
  return "Part-filled";
}

export function clashIds(shifts: RotaShift[]): Set<number> {
  const ids = new Set<number>();
  for (let i = 0; i < shifts.length; i += 1) {
    for (let j = i + 1; j < shifts.length; j += 1) {
      const left = shifts[i];
      const right = shifts[j];
      const overlap = new Date(left.startsAt) < new Date(right.endsAt) && new Date(right.startsAt) < new Date(left.endsAt);
      if (!overlap) continue;
      const shared = left.workerIds.some((id) => right.workerIds.includes(id));
      if (shared) {
        ids.add(left.id);
        ids.add(right.id);
      }
    }
  }
  return ids;
}
