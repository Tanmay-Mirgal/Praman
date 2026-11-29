import type { StudentDrive } from "@/lib/api";
import type { Tier } from "@/features/skills/schemas/types";

export type DriveTabId = "ready" | "almost" | "all";
export type Bucket = "auto_shortlisted" | "borderline" | "below_threshold";
export const BUCKET_LABEL: Record<Bucket, string> = { auto_shortlisted: "Auto-shortlisted", borderline: "Borderline", below_threshold: "Below threshold" };

export interface MatchSkillView {
  skill: string;
  tier: Tier | null;
}
export interface MatchView {
  score: number;
  bucket: Bucket;
  academics: "met" | "not_met" | "needs_confirmation";
  mustHave: MatchSkillView[];
  goodToHave: MatchSkillView[];
  missingMustHaves: string[];
  unverifiedMustHaves: string[];
  reasons: string[];
}
/** A drive as the student sees it: the legacy card and eligibility, plus the weighted match and which tab it belongs in. */
export type StudentDriveRow = StudentDrive & {
  ctcLpa: number | null;
  allowedBranches: string[];
  match: MatchView;
  tab: DriveTabId;
  qualifier: { skills: string[]; minutes: number; questions: number } | null;
};
