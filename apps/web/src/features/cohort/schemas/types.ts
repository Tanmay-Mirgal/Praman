export type HeatBy = "branch" | "batch";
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
  by: HeatBy;
  groups: string[];
  skills: string[];
  cells: HeatCell[];
  minCell: number;
}
export interface DemandRow {
  skill: string;
  demandRank: number;
  drives: number;
  demandPct: number;
  verifiedPct: number | null;
  gap: number | null;
  sample: string[];
  trend: { delta: number; direction: "up" | "down" | "flat"; points: number };
}
export interface Demand {
  drives: number;
  students: number;
  source: string;
  trend: { points: number; since: string | null };
  skills: DemandRow[];
}
