export const ROLES = ["student", "officer"] as const;
export type UserRole = (typeof ROLES)[number];

export const SKILL_CATEGORIES = ["language", "framework", "database", "tool", "concept"] as const;
export type SkillCategory = (typeof SKILL_CATEGORIES)[number];

/** The three plain labels a skill can carry. Nothing else. */
export const SKILL_STATUSES = ["self_declared", "evidence_linked", "verified"] as const;
export type SkillStatus = (typeof SKILL_STATUSES)[number];
export const SKILL_STATUS_LABEL: Record<SkillStatus, string> = {
  self_declared: "Self-declared",
  evidence_linked: "Evidence linked",
  verified: "Verified",
};

/** Hiring pipeline. Legacy values stay valid so old applications still load. */
export const STAGES = ["applied", "shortlisted", "interview_scheduled", "rejected", "withdrawn"] as const;
export const LEGACY_STAGES = ["interviewed", "offered", "joined"] as const;
export type Stage = (typeof STAGES)[number] | (typeof LEGACY_STAGES)[number];

export const ONBOARDING_STEPS = [
  { n: 1, title: "About you and your target role" },
  { n: 2, title: "Your resume" },
  { n: 3, title: "Your technical skills" },
  { n: 4, title: "Your projects and GitHub repositories" },
  { n: 5, title: "Your achievements" },
  { n: 6, title: "Review your profile" },
  { n: 7, title: "Generate your personal roadmap" },
] as const;
export const ONBOARDING_STEP_COUNT = ONBOARDING_STEPS.length;

export const COMMON_TARGET_ROLES = [
  "Backend Developer",
  "Frontend Developer",
  "Full-Stack Developer",
  "Software Engineer",
  "Data Analyst",
  "Data Scientist",
] as const;

export const ACHIEVEMENT_KINDS = ["hackathon", "certification", "internship", "award", "research", "other"] as const;
export type AchievementKind = (typeof ACHIEVEMENT_KINDS)[number];

export interface SessionUser {
  id: string;
  tenantId: string;
  role: UserRole;
  name: string;
}
