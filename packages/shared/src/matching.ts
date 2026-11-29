import type { RuleStatus } from "./eligibility";
import { sameSkill } from "./skills";
import { MISSING_WEIGHT, TIER_WEIGHT, type SkillTier } from "./skillTiers";

export type MatchBucket = "auto_shortlisted" | "borderline" | "below_threshold";
export const MATCH_THRESHOLDS = { auto: 80, borderline: 60 } as const;

export interface MatchInput {
  mustHave: string[];
  goodToHave: string[];
  held: Array<{ name: string; tier: SkillTier }>;
  /** The outcome of the academic rules (CGPA, backlogs, branch). */
  academics: RuleStatus;
}
/** `tier: null` means the skill is not on the student's profile at all. */
export interface MatchSkill {
  skill: string;
  tier: SkillTier | null;
}
export interface MatchResult {
  score: number;
  goodScore: number;
  bucket: MatchBucket;
  mustHave: MatchSkill[];
  goodToHave: MatchSkill[];
  missingMustHaves: string[];
  unverifiedMustHaves: string[];
  academics: RuleStatus;
  reasons: string[];
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const weight = (t: SkillTier | null) => (t === null ? MISSING_WEIGHT : TIER_WEIGHT[t]);
const lookup = (skill: string, held: MatchInput["held"]): MatchSkill => ({ skill, tier: held.find((h) => sameSkill(h.name, skill))?.tier ?? null });
const avg = (xs: MatchSkill[]) => xs.reduce((n, s) => n + weight(s.tier), 0) / xs.length;

/**
 * Deterministic weighted match, from tiers only (verified 1.0, project-backed 0.7, claimed 0.25, missing 0). The score
 * covers must-have skills; good-to-have skills only break ties. Model output never enters here.
 */
export function matchDrive(input: MatchInput): MatchResult {
  const mustHave = input.mustHave.map((s) => lookup(s, input.held));
  const goodToHave = input.goodToHave.map((s) => lookup(s, input.held));
  const score = mustHave.length ? round1(avg(mustHave) * 100) : 100;
  const goodScore = goodToHave.length ? round1(avg(goodToHave) * 100) : 0;
  const missingMustHaves = mustHave.filter((s) => s.tier === null).map((s) => s.skill);
  const unverifiedMustHaves = mustHave.filter((s) => s.tier !== "verified").map((s) => s.skill);

  let bucket: MatchBucket;
  if (input.academics === "not_met") bucket = "below_threshold";
  else if (score >= MATCH_THRESHOLDS.auto && missingMustHaves.length === 0) bucket = "auto_shortlisted";
  else if (score >= MATCH_THRESHOLDS.borderline) bucket = "borderline";
  else bucket = "below_threshold";

  const reasons: string[] = [];
  if (!mustHave.length) reasons.push("No must-have skills set");
  if (missingMustHaves.length) reasons.push(`Missing must-have skills: ${missingMustHaves.join(", ")}`);
  if (input.academics === "not_met") reasons.push("Academic requirements are not met");
  if (input.academics === "needs_confirmation") reasons.push("Academic records still need officer confirmation");
  return { score, goodScore, bucket, mustHave, goodToHave, missingMustHaves, unverifiedMustHaves, academics: input.academics, reasons };
}

const verifiedCount = (r: MatchResult) => [...r.mustHave, ...r.goodToHave].filter((s) => s.tier === "verified").length;
/** Best first: score, then good-to-have score, then how many skills are verified. */
export const compareMatches = (a: MatchResult, b: MatchResult): number => b.score - a.score || b.goodScore - a.goodScore || verifiedCount(b) - verifiedCount(a);

/**
 * The 1-2 must-have skills a student could verify with a short qualifier, in the drive's order. Null when there are
 * none, more than `max`, or the academic rules already fail (a test cannot fix those).
 */
export function qualifierSkills(input: MatchInput, max = 2): string[] | null {
  if (input.academics === "not_met") return null;
  const open = matchDrive(input).unverifiedMustHaves;
  return open.length >= 1 && open.length <= max ? open : null;
}

export type DriveTab = "ready" | "almost" | "all";

export function driveTab(input: MatchInput): { tab: DriveTab; qualifier: string[] | null } {
  const result = matchDrive(input);
  const qualifier = qualifierSkills(input);
  if (input.academics === "not_met") return { tab: "all", qualifier: null };
  if (result.bucket !== "below_threshold") return { tab: "ready", qualifier };
  return qualifier ? { tab: "almost", qualifier } : { tab: "all", qualifier: null };
}
