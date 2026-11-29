export type GapTier = "verified" | "project_backed" | "claimed" | "expired" | "missing";
export type Bucket = "auto_shortlisted" | "borderline" | "below_threshold";

export interface FitSkill {
  skill: string;
  kind: "required" | "preferred";
  tier: GapTier;
}
export interface Gap {
  verified: string[];
  projectBacked: string[];
  claimed: string[];
  expired: string[];
  missing: string[];
  requiredVerified: number;
  requiredTotal: number;
  nextStep: { skill: string; action: "refresh" | "add" | "verify" } | null;
}
export interface CompanyFit {
  driveId: string;
  company: string;
  roleTitle: string;
  deadline: string | null;
  ctcLpa: number | null;
  score: number;
  bucket: Bucket;
  academics: "met" | "not_met" | "needs_confirmation";
  tab: "ready" | "almost" | "all";
  skills: FitSkill[];
  otherDrives: number;
  gap: Gap;
  application: string | null;
}

export const BUCKET_LABEL: Record<Bucket, string> = { auto_shortlisted: "Auto-shortlisted", borderline: "Borderline", below_threshold: "Below threshold" };
export const TIER_WORD: Record<GapTier, string> = { verified: "Verified", project_backed: "Project-backed", claimed: "Claimed", expired: "Expired", missing: "Not on your profile" };
export const NEXT_STEP_TEXT: Record<"refresh" | "add" | "verify", (skill: string) => string> = {
  refresh: (s) => `Refresh ${s}: your proof expired`,
  add: (s) => `Add ${s} to your profile and build something with it`,
  verify: (s) => `Verify ${s} with a test`,
};
