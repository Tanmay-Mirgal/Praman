import type { RuleStatus } from "./eligibility";
import type { MatchBucket } from "./matching";
import type { SkillTier } from "./skillTiers";

/** `expired` is a skill whose proof lapsed (it counts as claimed in scoring but is shown apart so the fix is clear). */
export type GapTier = SkillTier | "missing" | "expired";
export interface FitSkill {
  skill: string;
  kind: "required" | "preferred";
  tier: GapTier;
}
export interface DriveFitInput {
  driveId: string;
  company: string;
  roleTitle: string;
  deadline: string | null;
  ctcLpa: number | null;
  /** The weighted match score for the drive, exactly as the drives list shows it. */
  score: number;
  bucket: MatchBucket;
  academics: RuleStatus;
  tab: "ready" | "almost" | "all";
  skills: FitSkill[];
}
export interface CompanyFit extends DriveFitInput {
  /** Other drives of the same company that ranked lower. */
  otherDrives: number;
}

const key = (c: string) => c.trim().toLowerCase();
const due = (d: string | null) => (d ? new Date(d).getTime() : Infinity);

/** One entry per company (its best drive), best fit first. Academically blocked companies rank last; ties go to the earlier deadline. */
export function rankCompanies(drives: DriveFitInput[]): CompanyFit[] {
  const best = new Map<string, { top: DriveFitInput; n: number }>();
  const better = (a: DriveFitInput, b: DriveFitInput) => compare(a, b) < 0;
  for (const d of drives) {
    const cur = best.get(key(d.company));
    if (!cur) best.set(key(d.company), { top: d, n: 0 });
    else best.set(key(d.company), { top: better(d, cur.top) ? d : cur.top, n: cur.n + 1 });
  }
  return [...best.values()].map(({ top, n }) => ({ ...top, otherDrives: n })).sort(compare);
}

function compare(a: DriveFitInput, b: DriveFitInput): number {
  const blocked = (x: DriveFitInput) => (x.academics === "not_met" ? 1 : 0);
  return blocked(a) - blocked(b) || b.score - a.score || due(a.deadline) - due(b.deadline) || a.company.localeCompare(b.company);
}

export interface GapBreakdown {
  verified: string[];
  projectBacked: string[];
  claimed: string[];
  expired: string[];
  missing: string[];
  requiredVerified: number;
  requiredTotal: number;
  nextStep: { skill: string; action: "refresh" | "add" | "verify" } | null;
}

/** The student's standing against a company's required skills, and the one thing to do next (first unmet skill in the drive's order). */
export function gapBreakdown(skills: FitSkill[]): GapBreakdown {
  const req = skills.filter((s) => s.kind === "required");
  const names = (t: GapTier) => req.filter((s) => s.tier === t).map((s) => s.skill);
  const first = req.find((s) => s.tier !== "verified");
  const action = (t: GapTier) => (t === "expired" ? "refresh" : t === "missing" ? "add" : "verify");
  return {
    verified: names("verified"),
    projectBacked: names("project_backed"),
    claimed: names("claimed"),
    expired: names("expired"),
    missing: names("missing"),
    requiredVerified: names("verified").length,
    requiredTotal: req.length,
    nextStep: first ? { skill: first.skill, action: action(first.tier) } : null,
  };
}
