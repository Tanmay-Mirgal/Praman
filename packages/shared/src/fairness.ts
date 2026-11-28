import { evaluate, type RuleSetDefinition } from "./rules";

export const IMPACT_THRESHOLD = 0.8;
export const SMALL_GROUP_N = 10;

export interface GroupStat {
  group: string;
  n: number;
  selected: number;
  rate: number;
  /** group rate / highest group rate; null when nobody in any group is selected */
  impactRatio: number | null;
  flagged: boolean;
  warning?: string;
}

export function groupStats(
  items: Array<{ group: string; selected: boolean }>,
): GroupStat[] {
  const byGroup = new Map<string, { n: number; selected: number }>();
  for (const it of items) {
    const g = byGroup.get(it.group) ?? { n: 0, selected: 0 };
    g.n++;
    if (it.selected) g.selected++;
    byGroup.set(it.group, g);
  }
  const rows = [...byGroup.entries()].map(([group, g]) => ({
    group,
    n: g.n,
    selected: g.selected,
    rate: g.n === 0 ? 0 : g.selected / g.n,
  }));
  const maxRate = Math.max(0, ...rows.map((r) => r.rate));
  return rows
    .map((r): GroupStat => {
      const impactRatio = maxRate === 0 ? null : r.rate / maxRate;
      return {
        ...r,
        impactRatio,
        flagged: impactRatio !== null && impactRatio < IMPACT_THRESHOLD,
        warning: r.n < SMALL_GROUP_N ? "small group (n<10), unreliable" : undefined,
      };
    })
    .sort((a, b) => a.group.localeCompare(b.group));
}

export interface CohortStudent {
  id: string;
  name: string;
  cgpa?: number | null;
  backlogs?: number | null;
  branch?: string | null;
  gender?: string | null;
  category?: string | null;
  verifiedSkillIds: string[];
}

export interface SimulationResult {
  current: { eligible: number; total: number };
  draft: { eligible: number; total: number };
  flips: Array<{ id: string; name: string; from: boolean; to: boolean; direction: "lost" | "gained" }>;
  fairness: { gender: GroupStat[]; category: GroupStat[]; branch: GroupStat[] };
}

/** Pure: evaluate the whole cohort under current vs draft rules. Writes nothing. */
export function simulate(
  cohort: CohortStudent[],
  current: RuleSetDefinition,
  draft: RuleSetDefinition,
): SimulationResult {
  const flips: SimulationResult["flips"] = [];
  let curEligible = 0;
  let draftEligible = 0;
  const draftRows: Array<{ s: CohortStudent; eligible: boolean }> = [];
  for (const s of cohort) {
    const before = evaluate(s, s.verifiedSkillIds, current).eligible;
    const after = evaluate(s, s.verifiedSkillIds, draft).eligible;
    if (before) curEligible++;
    if (after) draftEligible++;
    if (before !== after) {
      flips.push({
        id: s.id,
        name: s.name,
        from: before,
        to: after,
        direction: before ? "lost" : "gained",
      });
    }
    draftRows.push({ s, eligible: after });
  }
  const by = (key: "gender" | "category" | "branch") =>
    groupStats(draftRows.map((r) => ({ group: r.s[key] || "unknown", selected: r.eligible })));
  return {
    current: { eligible: curEligible, total: cohort.length },
    draft: { eligible: draftEligible, total: cohort.length },
    flips,
    fairness: { gender: by("gender"), category: by("category"), branch: by("branch") },
  };
}
