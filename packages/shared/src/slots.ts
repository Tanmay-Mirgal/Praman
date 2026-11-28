export interface TimeRange {
  start: Date;
  end: Date;
}

export const overlaps = (a: TimeRange, b: TimeRange): boolean => a.start < b.end && b.start < a.end;

/**
 * Walks each availability window in `minutes` steps and returns free, non-conflicting slots.
 * `busy` is everything already booked for the interviewer or a student being scheduled.
 */
export function freeSlots(windows: TimeRange[], minutes: number, busy: TimeRange[], limit: number): TimeRange[] {
  const out: TimeRange[] = [];
  const step = minutes * 60_000;
  for (const w of [...windows].sort((a, b) => a.start.getTime() - b.start.getTime())) {
    for (let t = w.start.getTime(); t + step <= w.end.getTime(); t += step) {
      const cand = { start: new Date(t), end: new Date(t + step) };
      if (busy.some((b) => overlaps(cand, b))) continue;
      out.push(cand);
      if (out.length >= limit) return out;
    }
  }
  return out;
}
