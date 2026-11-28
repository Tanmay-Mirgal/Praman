// Hiring pipeline stages + the unified placement metrics (pure, no AI, no DB).

export const STAGES = ["applied", "shortlisted", "interviewed", "offered", "joined", "rejected", "withdrawn"] as const;
export type Stage = (typeof STAGES)[number];

const NEXT: Record<Stage, Stage[]> = {
  applied: ["shortlisted", "rejected", "withdrawn"],
  shortlisted: ["interviewed", "rejected", "withdrawn"],
  interviewed: ["offered", "rejected", "withdrawn"],
  offered: ["joined", "rejected", "withdrawn"], // rejected here = offer declined/rescinded
  joined: [],
  rejected: [],
  withdrawn: [],
};

export const nextStages = (from: Stage): Stage[] => NEXT[from];
export const canAdvance = (from: Stage, to: Stage): boolean => NEXT[from].includes(to);
export const isTerminal = (s: Stage): boolean => NEXT[s].length === 0;

const RANK: Partial<Record<Stage, number>> = { applied: 0, shortlisted: 1, interviewed: 2, offered: 3, joined: 4 };

export interface HistoryEntry {
  stage: Stage;
  at: Date | string;
}

/** True when the application ever reached `stage` or any later pipeline stage. */
export function reached(history: HistoryEntry[], stage: Stage): boolean {
  const need = RANK[stage];
  if (need === undefined) return history.some((h) => h.stage === stage);
  return history.some((h) => (RANK[h.stage] ?? -1) >= need);
}

const when = (history: HistoryEntry[], stage: Stage): number | null => {
  const h = history.find((x) => x.stage === stage);
  return h ? new Date(h.at).getTime() : null;
};

export interface MetricsStudent {
  id: string;
  /** verified skill ids of the student */
  verifiedSkillIds: string[];
  /** skills required by the student's chosen target role (null = none chosen) */
  requiredSkillIds: string[] | null;
}
export interface MetricsApplication {
  userId: string;
  history: HistoryEntry[];
  feedbackCount: number;
}

export interface PlacementMetrics {
  students: number;
  placedStudents: number;
  placementRate: number | null;
  verifiedSkillCoverage: number | null;
  gapClosureRate: number | null;
  shortlistToOfferRatio: number | null;
  avgTimeToShortlistDays: number | null;
  recruiterEngagement: number | null;
}

const ratio = (num: number, den: number): number | null => (den === 0 ? null : num / den);

export function computeMetrics(students: MetricsStudent[], apps: MetricsApplication[]): PlacementMetrics {
  const placed = new Set(apps.filter((a) => reached(a.history, "offered")).map((a) => a.userId));
  const shortlisted = apps.filter((a) => reached(a.history, "shortlisted"));
  const offered = apps.filter((a) => reached(a.history, "offered"));

  let required = 0;
  let closed = 0;
  for (const s of students) {
    if (!s.requiredSkillIds?.length) continue;
    const have = new Set(s.verifiedSkillIds);
    required += s.requiredSkillIds.length;
    closed += s.requiredSkillIds.filter((id) => have.has(id)).length;
  }

  const days: number[] = [];
  for (const a of shortlisted) {
    const t0 = when(a.history, "applied");
    const t1 = when(a.history, "shortlisted");
    if (t0 !== null && t1 !== null && t1 >= t0) days.push((t1 - t0) / 86_400_000);
  }

  return {
    students: students.length,
    placedStudents: placed.size,
    placementRate: ratio(placed.size, students.length),
    verifiedSkillCoverage: ratio(students.filter((s) => s.verifiedSkillIds.length > 0).length, students.length),
    gapClosureRate: ratio(closed, required),
    shortlistToOfferRatio: ratio(offered.length, shortlisted.length),
    avgTimeToShortlistDays: days.length ? days.reduce((a, b) => a + b, 0) / days.length : null,
    recruiterEngagement: ratio(
      shortlisted.reduce((n, a) => n + a.feedbackCount, 0),
      shortlisted.length,
    ),
  };
}

/** mean / median / max of a list of CTC values (LPA); nulls when empty. */
export function ctcStats(values: number[]): { mean: number | null; median: number | null; max: number | null } {
  if (!values.length) return { mean: null, median: null, max: null };
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return {
    mean: s.reduce((a, b) => a + b, 0) / s.length,
    median: s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2,
    max: s[s.length - 1],
  };
}
