import { sameSkill, VERIFY_RUBRIC, type AssessmentResult } from "./skills";
import { isExpired } from "./skillExpiry";
import type { SkillStatus } from "./types";

/**
 * The three trust tiers a skill can have. Like skill status, the tier is derived from stored evidence every time and
 * never stored itself, so it cannot drift from its sources.
 */
export const SKILL_TIERS = ["claimed", "project_backed", "verified"] as const;
export type SkillTier = (typeof SKILL_TIERS)[number];
export const TIER_LABEL: Record<SkillTier, string> = { claimed: "Claimed", project_backed: "Project-backed", verified: "Verified" };

/** How much a skill at each tier counts toward a drive match. A skill missing from the profile counts for nothing. */
export const TIER_WEIGHT: Record<SkillTier, number> = { verified: 1, project_backed: 0.7, claimed: 0.25 };
export const MISSING_WEIGHT = 0;

export type EvidenceSource = "skill_test" | "bundle_assessment" | "drive_qualifier" | "mock_assessment" | "officer_confirmation" | "github_project" | "roadmap_project" | "mock_interview";

export interface Evidence {
  source: EvidenceSource;
  refId: string;
  verifiedAt: string | null;
  score: number | null;
  label: string;
  tier: "project_backed" | "verified";
  /** True once the proof is more than a year old (see skillExpiry). Expired evidence stays listed but no longer counts. */
  expired?: boolean;
}

export interface TierInput {
  confirmations: Array<{ skill: string; at?: string | null; note?: string }>;
  /** Passed single-skill tests only. */
  skillTests: Array<{ id: string; skill: string; percent: number; at: string }>;
  /** Passed bundle and qualifier assessments with the skills each one verified. */
  assessments: Array<{ id: string; kind: "bundle" | "qualifier"; passedSkills: string[]; percent: number; at: string }>;
  /** AI Mock results (aptitude topics, executed coding tests). Entries from skill tests are read from `skillTests` instead. */
  mock: AssessmentResult[];
  /** Projects imported from GitHub (ownership and non-fork already validated) with what the repo analysis detected. */
  /** Skills a mock interview backed (see interviewSkillSignals). Project-backed at most. Optional so older callers still work. */
  interviewSignals?: Array<{ id: string; skill: string; quotes: number; at: string | null }>;
  /** Roadmap milestones backed by a validated repository the student submitted. Optional so older callers still work. */
  roadmapProjects?: Array<{ id: string; skill: string; repoFullName: string; at: string | null }>;
  githubProjects: Array<{ id: string; title: string; repoFullName: string; skills: string[]; detectedSkills: string[]; importedAt?: string | null }>;
}

const time = (e: Evidence): number => (e.verifiedAt ? new Date(e.verifiedAt).getTime() : -Infinity);

/** Every piece of evidence behind one skill, newest first. Resume mentions, typed projects and AI inference are never evidence. */
export function skillEvidence(name: string, input: TierInput, now: Date = new Date()): Evidence[] {
  const out: Evidence[] = [];
  for (const c of input.confirmations) {
    if (sameSkill(c.skill, name)) out.push({ source: "officer_confirmation", refId: `confirm:${c.skill.toLowerCase()}`, verifiedAt: c.at ?? null, score: null, label: "Confirmed by a placement officer" + (c.note ? `: ${c.note}` : ""), tier: "verified" });
  }
  for (const t of input.skillTests) {
    if (sameSkill(t.skill, name)) out.push({ source: "skill_test", refId: t.id, verifiedAt: t.at, score: t.percent, label: `Skill test passed with ${t.percent}%`, tier: "verified" });
  }
  for (const a of input.assessments) {
    if (!a.passedSkills.some((s) => sameSkill(s, name))) continue;
    const bundle = a.kind === "bundle";
    out.push({ source: bundle ? "bundle_assessment" : "drive_qualifier", refId: a.id, verifiedAt: a.at, score: a.percent, label: bundle ? `Stack assessment passed (${a.percent}% overall)` : `Drive qualifier passed (${a.percent}%)`, tier: "verified" });
  }
  for (const m of input.mock) {
    if (!sameSkill(m.topic, name) || m.total < VERIFY_RUBRIC.minItems) continue;
    const pct = Math.round((m.correct / m.total) * 100);
    if (pct >= VERIFY_RUBRIC.minPercent) out.push({ source: "mock_assessment", refId: `mock:${m.topic.toLowerCase()}:${m.attemptNo}`, verifiedAt: m.at ?? null, score: pct, label: `Mock assessment ${m.attemptNo}: ${m.correct}/${m.total} on ${m.topic}`, tier: "verified" });
  }
  for (const p of input.githubProjects) {
    if (p.skills.some((s) => sameSkill(s, name)) && p.detectedSkills.some((s) => sameSkill(s, name))) {
      out.push({ source: "github_project", refId: p.id, verifiedAt: p.importedAt ?? null, score: null, label: `GitHub repository ${p.repoFullName} uses ${name}`, tier: "project_backed" });
    }
  }
  for (const r of input.roadmapProjects ?? []) {
    if (sameSkill(r.skill, name)) out.push({ source: "roadmap_project", refId: r.id, verifiedAt: r.at, score: null, label: `Roadmap project ${r.repoFullName} uses ${name}`, tier: "project_backed" });
  }
  for (const g of input.interviewSignals ?? []) {
    if (sameSkill(g.skill, name)) out.push({ source: "mock_interview", refId: g.id, verifiedAt: g.at, score: null, label: `Mock interview: ${name} came up in ${g.quotes} of your answers, each backed by the transcript`, tier: "project_backed" });
  }
  const seen = new Set<string>();
  return out
    .filter((e) => (seen.has(`${e.source}:${e.refId}`) ? false : (seen.add(`${e.source}:${e.refId}`), true)))
    .sort((a, b) => time(b) - time(a))
    .map((e) => (isExpired(e, now) ? { ...e, expired: true } : e));
}

export function skillTier(evidence: Evidence[]): SkillTier {
  if (evidence.some((e) => e.tier === "verified" && !e.expired)) return "verified";
  if (evidence.some((e) => e.tier === "project_backed" && !e.expired)) return "project_backed";
  return "claimed";
}

/** A skill saved before tiers existed: verified stays verified, anything else is simply claimed. */
export const legacyTier = (status: SkillStatus): SkillTier => (status === "verified" ? "verified" : "claimed");
