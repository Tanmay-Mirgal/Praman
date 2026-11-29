import mongoose, { Types } from "mongoose";
import {
  legacyTier,
  proofState,
  ONBOARDING_STEP_COUNT,
  skillEvidence,
  skillStatus,
  skillTier,
  type AssessmentResult,
  type Evidence,
  type ProofState,
  type SkillCategory,
  type SkillStatus,
  type SkillSupport,
  type SkillTier,
  type TierInput,
} from "@praman/shared";
import { AiMockSession, Assessment, MockAttempt, Profile, Skill, SkillTest, TargetRole, User } from "../../db/models";
import { getTenantId } from "../../db/context";
import { AppError } from "../../util/errors";

type ProfileDoc = InstanceType<typeof Profile>;

/**
 * Loads (or lazily creates) a student's profile. Existing students keep their data: skills they
 * had before the redesign are carried over as self-declared entries, and nothing is deleted.
 */
export async function ensureProfile(userId: string | Types.ObjectId): Promise<ProfileDoc> {
  const uid = new Types.ObjectId(String(userId));
  const found = await Profile.findOne({ userId: uid });
  if (found) return found;

  const imported: Array<{ name: string; category: SkillCategory }> = [];
  try {
    const rows = await mongoose.connection
      .collection("studentskills")
      .find({ userId: uid, tenantId: new Types.ObjectId(getTenantId()) })
      .toArray();
    if (rows.length) {
      const skills = await Skill.find({ _id: { $in: rows.map((r) => r.skillId) } }).lean();
      for (const s of skills) imported.push({ name: s.label, category: s.category as SkillCategory });
    }
  } catch {
    /* no legacy collection */
  }
  const user = await User.findById(uid);
  if (user && !user.targetRole && user.targetRoleId) {
    const role = await TargetRole.findById(user.targetRoleId).lean();
    if (role) {
      user.targetRole = role.title;
      await user.save();
    }
  }
  try {
    return await Profile.create({ userId: uid, skills: imported, legacyImported: imported.length > 0 });
  } catch {
    // Two requests raced to create it.
    const again = await Profile.findOne({ userId: uid });
    if (again) return again;
    throw new AppError(500, "profile_failed", "Could not load your profile");
  }
}

/** Completed mock attempts reduced to per-topic scores that the skill rubric can read. */
export async function assessmentsFor(userId: string | Types.ObjectId): Promise<AssessmentResult[]> {
  const attempts = await MockAttempt.find({ userId: new Types.ObjectId(String(userId)), status: "completed" }).lean();
  const out: AssessmentResult[] = [];
  for (const a of attempts) {
    const rounds = (a.rounds ?? {}) as {
      aptitude?: { byTopic?: Record<string, { correct: number; total: number }> };
      machine?: { problems?: Array<{ topic: string; passed: number; testCount: number }> };
    };
    for (const [topic, t] of Object.entries(rounds.aptitude?.byTopic ?? {})) {
      out.push({ topic, correct: t.correct, total: t.total, attemptNo: a.attemptNo ?? 1 });
    }
    for (const p of rounds.machine?.problems ?? []) {
      out.push({ topic: p.topic, correct: p.passed, total: p.testCount, attemptNo: a.attemptNo ?? 1 });
    }
  }
  // AI Mock Interviews: aptitude topic tallies and executed coding tests (per skill tag). Only finished attempts count.
  const finished = await AiMockSession.find({ userId: new Types.ObjectId(String(userId)), state: "COMPLETED" }).sort({ completedAt: 1 }).lean();
  finished.forEach((s, i) => {
    const byTopic = (s.rounds?.aptitude?.result as { byTopic?: Record<string, { correct: number; total: number }> } | undefined)?.byTopic ?? {};
    for (const [topic, t] of Object.entries(byTopic)) out.push({ topic, correct: t.correct, total: t.total, attemptNo: i + 1, at: s.completedAt ? new Date(s.completedAt).toISOString() : undefined });
    const items = (s.rounds?.coding?.result as { items?: Array<{ skillTags: string[]; passed: number; total: number }> } | undefined)?.items ?? [];
    for (const it of items) for (const tag of it.skillTags ?? []) if (it.total > 0) out.push({ topic: tag, correct: it.passed, total: it.total, attemptNo: i + 1, at: s.completedAt ? new Date(s.completedAt).toISOString() : undefined });
  });
  // Passed skill tests (80%+) verify the skill on their own. Failed, abandoned and expired attempts never count.
  const passed = await SkillTest.find({ userId: new Types.ObjectId(String(userId)), status: "passed" }).sort({ percent: -1, completedAt: -1 }).lean();
  const best = new Map<string, (typeof passed)[number]>();
  for (const t of passed) if (!best.has(t.skill.toLowerCase())) best.set(t.skill.toLowerCase(), t);
  for (const t of best.values()) out.push({ topic: t.skill, correct: t.correct ?? 0, total: t.total ?? 0, attemptNo: t.attemptNo ?? 1, source: "skilltest" });
  return out;
}

export interface SkillView {
  name: string;
  category: SkillCategory;
  status: SkillStatus;
  support: SkillSupport[];
  tier: SkillTier;
  evidences: Evidence[];
  /** Whether the proof behind the skill is current, about to lapse, expired, or carries no date (never expires). */
  proof: { state: ProofState; expiresAt: string | null; lastVerifiedAt: string | null };
}

/**
 * Everything that can back a skill, read fresh each time (tier is derived, never stored). Skill-test results arrive
 * through `skillTests`, so their entries in `assessments` are left out of `mock` to avoid counting them twice.
 */
export async function tierInputFor(userId: string | Types.ObjectId, profile: ProfileDoc, assessments: AssessmentResult[]): Promise<TierInput> {
  const uid = new Types.ObjectId(String(userId));
  const [tests, papers] = await Promise.all([SkillTest.find({ userId: uid, status: "passed" }).lean(), Assessment.find({ userId: uid, status: "passed" }).lean()]);
  return {
    confirmations: profile.confirmations.map((c) => ({ skill: c.skill ?? "", at: c.at ? new Date(c.at).toISOString() : null, note: c.note ?? undefined })),
    skillTests: tests.map((t) => ({ id: String(t._id), skill: t.skill, percent: Math.round(t.percent ?? 0), at: new Date(t.completedAt ?? t.updatedAt ?? Date.now()).toISOString() })),
    assessments: papers.map((a) => ({ id: String(a._id), kind: a.kind as "bundle" | "qualifier", passedSkills: a.passedSkills ?? [], percent: Math.round(a.percent ?? 0), at: new Date(a.completedAt ?? Date.now()).toISOString() })),
    mock: assessments.filter((a) => a.source !== "skilltest"),
    githubProjects: profile.projects
      .filter((p) => p.origin === "github" && p.repo)
      .map((p) => ({ id: String(p._id), title: p.title, repoFullName: p.repo!.fullName, skills: p.skills, detectedSkills: p.repo!.detectedSkills ?? [], importedAt: p.repo!.importedAt ? new Date(p.repo!.importedAt).toISOString() : null })),
  };
}

/** Skill views with status (unchanged) plus tier and evidence. Without `tier` input the tier falls back to the legacy mapping. */
export function skillViews(profile: ProfileDoc, assessments: AssessmentResult[], tierInput?: TierInput, now: Date = new Date()): SkillView[] {
  const input = {
    projects: profile.projects.map((p) => ({ title: p.title, skills: p.skills })),
    achievements: profile.achievements.map((a) => ({ title: a.title, skills: a.skills })),
    assessments,
    confirmations: profile.confirmations.map((c) => ({ skill: c.skill ?? "", note: c.note ?? undefined })),
  };
  return profile.skills.map((s) => {
    const st = skillStatus(s.name, input);
    const evidences = tierInput ? skillEvidence(s.name, tierInput, now) : [];
    const proof = proofState(evidences, now);
    // A skill whose only verifying proof has lapsed is no longer Verified anywhere (eligibility, readiness, public link).
    const lapsed = proof.state === "expired" || (st.status === "verified" && evidences.some((e) => e.expired && e.tier === "verified") && !evidences.some((e) => !e.expired && e.tier === "verified"));
    const status: SkillStatus = st.status === "verified" && lapsed ? (st.support.some((x) => x.type === "project" || x.type === "achievement") ? "evidence_linked" : "self_declared") : st.status;
    return { name: s.name, category: s.category as SkillCategory, ...st, status, tier: tierInput ? skillTier(evidences) : legacyTier(st.status), evidences, proof };
  });
}

/** The full view of a student's skills: status, tier and the evidence behind each. */
export async function loadSkillViews(userId: string | Types.ObjectId, profile: ProfileDoc): Promise<SkillView[]> {
  const assessments = await assessmentsFor(userId);
  return skillViews(profile, assessments, await tierInputFor(userId, profile, assessments));
}

export const basicsComplete = (u: { name?: string | null; collegeEmail?: string | null; branch?: string | null; gradYear?: number | null; targetRole?: string | null }): boolean =>
  Boolean(u.name && u.collegeEmail && u.branch && u.gradYear && u.targetRole);

/** The step the wizard should open on: the first one the student has not completed. 8 = onboarding finished. */
export function currentStep(user: Parameters<typeof basicsComplete>[0] & { onboardingDone?: boolean | null }, profile: ProfileDoc): number {
  if (user.onboardingDone) return ONBOARDING_STEP_COUNT + 1;
  if (!basicsComplete(user) || !profile.stepsDone.includes(1)) return 1;
  for (let n = 2; n <= 6; n++) if (!profile.stepsDone.includes(n)) return n;
  return 7;
}

export async function markStep(profile: ProfileDoc, n: number): Promise<void> {
  if (!profile.stepsDone.includes(n)) {
    profile.stepsDone.push(n);
    await profile.save();
  }
}

export const newId = () => new Types.ObjectId();
