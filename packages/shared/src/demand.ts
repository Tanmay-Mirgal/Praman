export interface DemandRow {
  skill: string;
  drives: number;
}
export interface DemandAlignment {
  skill: string;
  demandRank: number;
  drives: number;
  /** Share of the college's published drives asking for the skill. */
  demandPct: number;
  /** Share of students whose proof of the skill is verified; null when no student data. */
  verifiedPct: number | null;
  /** Demand share minus verified share, in points. Positive means employers want it more than the cohort can prove. */
  gap: number | null;
}

const pct = (n: number, of: number) => Math.round((n / of) * 100);

export function alignDemand(demand: { total: number; skills: DemandRow[] }, cohort: Array<{ skill: string; verified: number; students: number }>): DemandAlignment[] {
  if (demand.total === 0) return [];
  return [...demand.skills]
    .sort((a, b) => b.drives - a.drives)
    .map((d, i) => {
      const c = cohort.find((x) => x.skill.toLowerCase() === d.skill.toLowerCase());
      const demandPct = pct(d.drives, demand.total);
      const verifiedPct = c && c.students > 0 ? pct(c.verified, c.students) : null;
      return { skill: d.skill, demandRank: i + 1, drives: d.drives, demandPct, verifiedPct, gap: verifiedPct === null ? null : demandPct - verifiedPct };
    });
}

export interface DemandSnapshotRow {
  week: string;
  total: number;
  counts: Record<string, number>;
}
const share = (s: DemandSnapshotRow, skill: string) => (s.total > 0 ? ((s.counts[skill] ?? 0) / s.total) * 100 : 0);

/** Change in the share of drives asking for a skill, newest snapshot against the oldest. Moves under 5 points are "flat". */
export function demandTrend(snapshots: DemandSnapshotRow[], skill: string): { delta: number; direction: "up" | "down" | "flat"; points: number } {
  const sorted = [...snapshots].sort((a, b) => a.week.localeCompare(b.week));
  if (sorted.length < 2) return { delta: 0, direction: "flat", points: sorted.length };
  const delta = Math.round(share(sorted[sorted.length - 1], skill) - share(sorted[0], skill));
  return { delta, direction: delta >= 5 ? "up" : delta <= -5 ? "down" : "flat", points: sorted.length };
}

/** ISO 8601 week key, for example "2026-W49". */
export function weekOf(d: Date): string {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const year = t.getUTCFullYear();
  const week = Math.ceil(((t.getTime() - Date.UTC(year, 0, 1)) / 86_400_000 + 1) / 7);
  return `${year}-W${String(week).padStart(2, "0")}`;
}
