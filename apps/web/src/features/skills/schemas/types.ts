import type { SkillView } from "@/lib/api";

export type Tier = "claimed" | "project_backed" | "verified";
export const TIER_LABEL: Record<Tier, string> = { claimed: "Claimed", project_backed: "Project-backed", verified: "Verified" };
export const TIER_HELP: Record<Tier, string> = {
  claimed: "You listed this skill. Nothing has verified it yet.",
  project_backed: "A GitHub repository you linked uses this skill. A stack assessment would verify it.",
  verified: "You passed an assessment, or an officer confirmed it.",
};
export const TIER_ORDER: Tier[] = ["verified", "project_backed", "claimed"];

/** Skill as the API sends it, with the tier filled in (older responses fall back to the status). */
export type TieredSkill = SkillView & { tier: Tier; evidences: NonNullable<SkillView["evidences"]> };
export const tiered = (s: SkillView): TieredSkill => ({ ...s, tier: s.tier ?? (s.status === "verified" ? "verified" : "claimed"), evidences: s.evidences ?? [] });

export interface Bundle {
  id: string;
  title: string;
  skills: Array<{ name: string; tier: Tier | null }>;
  minutes: number;
  questions: number;
  unlocks: number;
}
export interface Bundles {
  bundles: Bundle[];
  nextBundleId: string | null;
}

export type AssessmentTarget = { kind: "bundle"; bundleId: string } | { kind: "qualifier"; driveId: string };
export interface PreparedAssessment {
  id: string;
  kind: "bundle" | "qualifier";
  skills: string[];
  minutes: number;
  questions: number;
}
export interface StartedAssessment {
  id: string;
  kind: "bundle" | "qualifier";
  skills: string[];
  minutes: number;
  expiresAt: string;
  questions: Array<{ skill: string; text: string; code: string; options: string[] }>;
}
export interface AssessmentResult {
  status: "passed" | "failed";
  kind: "bundle" | "qualifier";
  percent: number;
  perSkill: Array<{ skill: string; correct: number; total: number; passed: boolean }>;
  passedSkills: string[];
  unlocked: { driveId: string } | null;
  review: Array<{ skill: string; text: string; code: string; options: string[]; yourAnswer: number | null; answerIndex: number; explanation: string }>;
}

/** Same idea as the server's normSkill, enough for matching a skill name in a list on the page. */
export const normSkillName = (s: string): string => s.trim().toLowerCase().replace(/\s+/g, " ");

export type ProofState = "current" | "expiring" | "expired" | "untimed";
export interface RefreshItem {
  skill: string;
  state: "expiring" | "expired";
  expiresAt: string;
  route: { kind: "bundle" | "skill_test"; id: string };
}
export const fmtDate = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) : null);
