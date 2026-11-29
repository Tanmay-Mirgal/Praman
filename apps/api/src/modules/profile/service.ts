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
import { AiMockEvaluation, AiMockSession, Assessment, MockAttempt, Profile, Roadmap, Skill, SkillTest, TargetRole, User } from "../../db/models";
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

/**
 * Completed mock attempts, AI mock results and passed skill tests for many students at once, reduced to per-topic scores
 * the skill rubric can read. One query per collection however many students there are.
 */
export async function assessmentsForMany(userIds: Array<string | Types.ObjectId>): Promise<Map<string, AssessmentResult[]>> {
  const ids = userIds.map((u) => new Types.ObjectId(String(u)));
  const out = new Map<string, AssessmentResult[]>(ids.map((id) => [String(id), []]));
  const [attempts, finished, passed] = await Promise.all([
    MockAttempt.find({ userId: { $in: ids }, status: "completed" }).lean(),
    // AI Mock Interviews: aptitude topic tallies and executed coding tests (per skill tag). Only finished attempts count.
    AiMockSession.find({ userId: { $in: ids }, state: "COMPLETED" }).sort({ completedAt: 1 }).lean(),
    // Passed skill tests (80%+) verify the skill on their own. Failed, abandoned and expired attempts never count.
    SkillTest.find({ userId: { $in: ids }, status: "passed" }).sort({ percent: -1, completedAt: -1 }).lean(),
  ]);
  for (const a of attempts) {
    const list = out.get(String(a.userId))!;
    const rounds = (a.rounds ?? {}) as {
      aptitude?: { byTopic?: Record<string, { correct: number; total: number }> };
      machine?: { problems?: Array<{ topic: string; passed: number; testCount: number }> };
    };
    for (const [topic, t] of Object.entries(rounds.aptitude?.byTopic ?? {})) list.push({ topic, correct: t.correct, total: t.total, attemptNo: a.attemptNo ?? 1 });
    for (const p of rounds.machine?.problems ?? []) list.push({ topic: p.topic, correct: p.passed, total: p.testCount, attemptNo: a.attemptNo ?? 1 });
  }
  const nth = new Map<string, number>();
  for (const s of finished) {
    const key = String(s.userId);
    const list = out.get(key)!;
    const i = nth.get(key) ?? 0;
    nth.set(key, i + 1);
    const at = s.completedAt ? new Date(s.completedAt).toISOString() : undefined;
    const byTopic = (s.rounds?.aptitude?.result as { byTopic?: Record<string, { correct: number; total: number }> } | undefined)?.byTopic ?? {};
    for (const [topic, t] of Object.entries(byTopic)) list.push({ topic, correct: t.correct, total: t.total, attemptNo: i + 1, at });
    const items = (s.rounds?.coding?.result as { items?: Array<{ skillTags: string[]; passed: number; total: number }> } | undefined)?.items ?? [];
    for (const it of items) for (const tag of it.skillTags ?? []) if (it.total > 0) list.push({ topic: tag, correct: it.passed, total: it.total, attemptNo: i + 1, at });
  }
  const seen = new Set<string>();
  for (const t of passed) {
    const key = `${t.userId}:${t.skill.toLowerCase()}`;
    if (seen.has(key)) continue; // best result per skill
    seen.add(key);
    out.get(String(t.userId))!.push({ topic: t.skill, correct: t.correct ?? 0, total: t.total ?? 0, attemptNo: t.attemptNo ?? 1, source: "skilltest" });
  }
  return out;
}

/** Completed mock attempts reduced to per-topic scores that the skill rubric can read. */
export async function assessmentsFor(userId: string | Types.ObjectId): Promise<AssessmentResult[]> {
  return (await assessmentsForMany([userId])).get(String(userId)) ?? [];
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

type TestRow = { _id: unknown; skill: string; percent?: number | null; completedAt?: Date | null; updatedAt?: Date | null };
type PaperRow = { _id: unknown; kind: string; passedSkills?: string[]; percent?: number | null; completedAt?: Date | null };
type RoadmapProofRow = { id: string; skill: string; repoFullName: string; at: string | null };
type InterviewSignalRow = { id: string; skill: string; quotes: number; at: string | null };
function toTierInput(profile: ProfileDoc, assessments: AssessmentResult[], tests: TestRow[], papers: PaperRow[], roadmapProjects: RoadmapProofRow[] = [], interviewSignals: InterviewSignalRow[] = []): TierInput {
  return {
    roadmapProjects,
    interviewSignals,
    confirmations: profile.confirmations.map((c) => ({ skill: c.skill ?? "", at: c.at ? new Date(c.at).toISOString() : null, note: c.note ?? undefined })),
    skillTests: tests.map((t) => ({ id: String(t._id), skill: t.skill, percent: Math.round(t.percent ?? 0), at: new Date(t.completedAt ?? t.updatedAt ?? Date.now()).toISOString() })),
    assessments: papers.map((a) => ({ id: String(a._id), kind: a.kind as "bundle" | "qualifier", passedSkills: a.passedSkills ?? [], percent: Math.round(a.percent ?? 0), at: new Date(a.completedAt ?? Date.now()).toISOString() })),
    mock: assessments.filter((a) => a.source !== "skilltest"),
    githubProjects: profile.projects
      .filter((p) => p.origin === "github" && p.repo)
      .map((p) => ({ id: String(p._id), title: p.title, repoFullName: p.repo!.fullName, skills: p.skills, detectedSkills: p.repo!.detectedSkills ?? [], importedAt: p.repo!.importedAt ? new Date(p.repo!.importedAt).toISOString() : null })),
  };
}

/** Tier inputs for many students with two queries in total (passed skill tests and passed assessments). */
export async function tierInputsForMany(students: Array<{ userId: string | Types.ObjectId; profile: ProfileDoc; assessments: AssessmentResult[] }>): Promise<Map<string, TierInput>> {
  const ids = students.map((s) => new Types.ObjectId(String(s.userId)));
  const [tests, papers, roadmaps, interviews] = await Promise.all([SkillTest.find({ userId: { $in: ids }, status: "passed" }).lean(), Assessment.find({ userId: { $in: ids }, status: "passed" }).lean(), Roadmap.find({ userId: { $in: ids }, "milestones.proof": { $exists: true } }).select("userId milestones").lean(), AiMockEvaluation.find({ userId: { $in: ids }, kind: "interview", "signals.0": { $exists: true } }).select("userId signals createdAt").lean()]);
  const signals = new Map<string, InterviewSignalRow[]>();
  for (const e of interviews) {
    for (const g of e.signals ?? []) if (g.skill) signals.set(String(e.userId), [...(signals.get(String(e.userId)) ?? []), { id: `interview:${e._id}:${g.skill.toLowerCase()}`, skill: g.skill, quotes: g.quotes ?? 0, at: e.createdAt ? new Date(e.createdAt).toISOString() : null }]);
  }
  const proofs = new Map<string, RoadmapProofRow[]>();
  for (const r of roadmaps) {
    for (const m of r.milestones ?? []) {
      if (m.proof?.repoFullName) proofs.set(String(r.userId), [...(proofs.get(String(r.userId)) ?? []), { id: String(m._id), skill: m.skill, repoFullName: m.proof.repoFullName, at: m.proof.at ? new Date(m.proof.at).toISOString() : null }]);
    }
  }
  const by = <T extends { userId?: unknown }>(rows: T[]) => {
    const m = new Map<string, T[]>();
    for (const r of rows) m.set(String(r.userId), [...(m.get(String(r.userId)) ?? []), r]);
    return m;
  };
  const t = by(tests);
  const a = by(papers);
  return new Map(students.map((s) => [String(s.userId), toTierInput(s.profile, s.assessments, t.get(String(s.userId)) ?? [], a.get(String(s.userId)) ?? [], proofs.get(String(s.userId)) ?? [], signals.get(String(s.userId)) ?? [])]));
}

/**
 * Everything that can back a skill, read fresh each time (tier is derived, never stored). Skill-test results arrive
 * through `skillTests`, so their entries in `assessments` are left out of `mock` to avoid counting them twice.
 */
export async function tierInputFor(userId: string | Types.ObjectId, profile: ProfileDoc, assessments: AssessmentResult[]): Promise<TierInput> {
  return (await tierInputsForMany([{ userId, profile, assessments }])).get(String(userId))!;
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
