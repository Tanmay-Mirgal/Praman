export const ROLES = ["student", "officer", "recruiter", "mentor"] as const;
export type UserRole = (typeof ROLES)[number];

// claimed -> observed (repo-level signal only) -> evidence_linked (authored files) -> verified -> expired
export const SKILL_STATES = ["claimed", "observed", "evidence_linked", "verified", "expired"] as const;
export type SkillState = (typeof SKILL_STATES)[number];

export const SKILL_SOURCES = ["manual", "github", "attestation"] as const;
export type SkillSource = (typeof SKILL_SOURCES)[number];

export const SKILL_CATEGORIES = ["language", "framework", "database", "tool", "concept"] as const;
export type SkillCategory = (typeof SKILL_CATEGORIES)[number];

export interface SessionUser {
  id: string;
  tenantId: string;
  role: UserRole;
  name: string;
}
