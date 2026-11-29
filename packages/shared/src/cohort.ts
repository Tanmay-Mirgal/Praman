export type CohortSkillState = "verified" | "project_backed" | "claimed" | "expired" | "missing";
export interface CohortRow {
  /** The student's id, when the caller needs to name who is in a group. */
  id?: string;
  branch: string | null;
  batch: number | null;
  /** State of each tracked skill for this student; a skill absent from the map is missing. */
  skills: Record<string, CohortSkillState>;
}
/** Groups smaller than this are never shown as a percentage: one student's result must not be readable from a cell. */
export const MIN_COHORT_CELL = 3;

export interface HeatCell {
  group: string;
  skill: string;
  students: number;
  verified: number;
  projectBacked: number;
  pct: number | null;
  suppressed: boolean;
}
export interface Heatmap {
  by: "branch" | "batch";
  groups: string[];
  skills: string[];
  cells: HeatCell[];
  minCell: number;
}

const groupOf = (r: CohortRow, by: "branch" | "batch"): string => {
  const v = by === "branch" ? r.branch?.trim() : r.batch;
  return v ? String(v) : "Unknown";
};

/** Verified share of each branch (or batch) per tracked skill. Only `verified` counts as verified; expired and claimed do not. */
export function buildHeatmap(rows: CohortRow[], skills: string[], by: "branch" | "batch"): Heatmap {
  const groups = [...new Set(rows.map((r) => groupOf(r, by)))].sort((a, b) => (a === "Unknown" ? 1 : b === "Unknown" ? -1 : a.localeCompare(b, undefined, { numeric: true })));
  const cells: HeatCell[] = [];
  for (const group of groups) {
    const members = rows.filter((r) => groupOf(r, by) === group);
    for (const skill of skills) {
      const verified = members.filter((m) => m.skills[skill] === "verified").length;
      const projectBacked = members.filter((m) => m.skills[skill] === "project_backed").length;
      const suppressed = members.length < MIN_COHORT_CELL;
      cells.push({ group, skill, students: members.length, verified, projectBacked, pct: suppressed ? null : Math.round((verified / members.length) * 100), suppressed });
    }
  }
  return { by, groups, skills, cells, minCell: MIN_COHORT_CELL };
}
