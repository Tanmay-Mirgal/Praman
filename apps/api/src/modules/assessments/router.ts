import "express-async-errors"; // routes defined at import time must be wrapped even when a test imports this file before the app
import { Router, type RequestHandler } from "express";
import { z } from "zod";
import { Types } from "mongoose";
import { BUNDLE_TEST, QUALIFIER_TEST, SKILL_BUNDLES, bundleMinutes, bundlesForRole, categoryOf, gradeAssessment, nextBundle, normSkill, qualifierSkills, sameSkill, type SkillTier } from "@praman/shared";
import { Assessment, Drive, User } from "../../db/models";
import { requireAuth } from "../../middleware/auth";
import { requireRole } from "../../middleware/rbac";
import { AppError, notFound, parseObjectId } from "../../util/errors";
import { append } from "../audit/audit";
import { loadStudentContext, matchFor, matchInputFrom } from "../drives/matching";
import { assertLlm } from "../aimock/llm";
import { ensureProfile } from "../profile/service";
import { writePaper } from "./paper";

/**
 * Bundle assessments (one test, 4-6 related skills) and drive qualifiers (a short test on the 1-2 must-have skills a
 * student is missing for one drive). Same trust rules as skill tests: the paper is written ahead of time, answer keys
 * never leave the server before the attempt ends, leaving full screen ends the attempt, and grading is deterministic.
 */
export const assessmentRouter = Router();
assessmentRouter.use("/me/assessments", requireAuth, requireRole("student"));

const hits = new Map<string, number[]>();
/** Test hook. */
export const resetAssessmentLimits = (): void => hits.clear();
const limit = (bucket: string, max: number, windowMs: number): RequestHandler => (req, _res, next) => {
  const key = `${req.user!.id}:${bucket}`;
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= max) return next(new AppError(429, "rate_limited", "Too many requests. Please slow down and try again shortly."));
  recent.push(now);
  hits.set(key, recent);
  next();
};

const oid = (id: string) => new Types.ObjectId(id);
const PREPARED_FRESH_MS = 30 * 60 * 1000;
const sameSkills = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => sameSkill(x, b[i]));

assessmentRouter.get("/me/assessments/bundles", async (req, res) => {
  const uid = oid(req.user!.id);
  const [user, ctx] = await Promise.all([User.findById(uid).lean(), loadStudentContext(uid)]);
  const role = user?.targetRole ?? "";
  const tiers = new Map<string, SkillTier>(ctx.held.map((h) => [normSkill(h.name), h.tier]));
  const bundles = bundlesForRole(role).map((b) => ({
    id: b.id,
    title: b.title,
    skills: b.skills.map((name) => ({ name, tier: tiers.get(normSkill(name)) ?? null })),
    minutes: bundleMinutes(b.skills.length),
    questions: b.skills.length * BUNDLE_TEST.questionsPerSkill,
    unlocks: b.skills.filter((s) => tiers.get(normSkill(s)) !== "verified").length,
  }));
  res.json({ bundles, nextBundleId: nextBundle(role, tiers)?.id ?? null });
});

const prepareBody = z.discriminatedUnion("kind", [z.object({ kind: z.literal("bundle"), bundleId: z.string().max(40) }), z.object({ kind: z.literal("qualifier"), driveId: z.string().max(40) })]);

// One paper is written per student and target at a time, so a double click never writes (or bills) it twice.
const writing = new Map<string, Promise<InstanceType<typeof Assessment>>>();

assessmentRouter.post("/me/assessments/prepare", limit("prepare", 6, 10 * 60_000), async (req, res) => {
  const body = prepareBody.parse(req.body);
  const uid = oid(req.user!.id);
  let skills: string[];
  let perSkill: number;
  let minutes: number;
  let target: { bundleId?: string; driveId?: Types.ObjectId };
  if (body.kind === "bundle") {
    const bundle = SKILL_BUNDLES.find((b) => b.id === body.bundleId);
    if (!bundle) throw new AppError(400, "unknown_bundle", "Pick a stack assessment from the list");
    skills = bundle.skills;
    perSkill = BUNDLE_TEST.questionsPerSkill;
    minutes = bundleMinutes(skills.length);
    target = { bundleId: bundle.id };
  } else {
    const drive = await Drive.findOne({ _id: parseObjectId(body.driveId, "Drive"), status: "published" });
    if (!drive) throw notFound("Drive");
    const closes = drive.deadline ?? drive.date;
    if (closes && closes.getTime() < Date.now()) throw new AppError(409, "deadline_passed", "The application deadline for this drive has passed");
    const gap = qualifierSkills(matchInputFrom(await loadStudentContext(uid), drive));
    if (!gap) throw new AppError(409, "no_gap", "A qualifier is only offered when you are missing one or two verified must-have skills for this drive.");
    skills = gap;
    perSkill = QUALIFIER_TEST.questionsPerSkill;
    minutes = QUALIFIER_TEST.minutes;
    target = { driveId: drive._id };
  }
  assertLlm(); // no model: say so before anything is stored

  const key = `${uid}:${body.kind}:${target.bundleId ?? target.driveId}:${skills.join(",")}`;
  let job = writing.get(key);
  if (!job) {
    job = (async () => {
      const where = { userId: uid, kind: body.kind, status: "prepared", ...(target.bundleId ? { bundleId: target.bundleId } : { driveId: target.driveId }) };
      const fresh = await Assessment.findOne({ ...where, createdAt: { $gt: new Date(Date.now() - PREPARED_FRESH_MS) } });
      if (fresh && sameSkills(fresh.skills, skills)) return fresh;
      await Assessment.deleteMany(where);
      const earlier = await Assessment.find({ userId: uid, skills: { $in: skills }, status: { $ne: "prepared" } }).sort({ createdAt: -1 }).limit(3).lean();
      const attemptNo = (await Assessment.countDocuments({ userId: uid, skills: { $in: skills }, status: { $ne: "prepared" } })) + 1;
      const avoid = Object.fromEntries(skills.map((s) => [s, earlier.flatMap((e) => e.questions.filter((q) => q.skill && sameSkill(q.skill, s)).map((q) => (q.text ?? "").slice(0, 120)))]));
      const questions = await writePaper(skills, perSkill, attemptNo, avoid);
      return Assessment.create({ userId: uid, kind: body.kind, ...target, skills, questions, status: "prepared", minutes });
    })().finally(() => writing.delete(key));
    writing.set(key, job);
  }
  const paper = await job;
  res.status(201).json({ id: String(paper._id), kind: paper.kind, skills, minutes, questions: paper.questions.length });
});

async function owned(req: { user?: { id: string } }, id: string) {
  const a = await Assessment.findOne({ _id: parseObjectId(id, "Assessment"), userId: oid(req.user!.id) });
  if (!a) throw notFound("Assessment");
  return a;
}

assessmentRouter.post("/me/assessments/:id/start", async (req, res) => {
  const uid = oid(req.user!.id);
  const a = await owned(req, req.params.id);
  if (a.status !== "prepared") throw new AppError(409, "not_prepared", `This assessment cannot be started (${a.status}). Prepare a new one.`);
  // Only one live attempt at a time. Starting again (or reloading mid-test) closes the old one.
  await Assessment.updateMany({ userId: uid, status: "in_progress" }, { $set: { status: "violated", violation: { reason: "restarted", at: new Date() }, completedAt: new Date() } });
  const now = new Date();
  a.status = "in_progress";
  a.startedAt = now;
  a.expiresAt = new Date(now.getTime() + (a.minutes ?? 15) * 60_000); // the clock starts now, not when the paper was written
  await a.save();
  await append(req.user!.id, "assessment.started", { id: String(a._id), kind: a.kind, skills: a.skills });
  res.status(201).json({
    id: String(a._id),
    kind: a.kind,
    skills: a.skills,
    minutes: a.minutes,
    expiresAt: a.expiresAt,
    questions: a.questions.map((q) => ({ skill: q.skill, text: q.text, code: q.code ?? "", options: q.options })),
  });
});

// The browser reports leaving full screen / switching tab. The server ends the attempt, so a modified client cannot undo it.
assessmentRouter.post("/me/assessments/:id/violation", async (req, res) => {
  const { reason } = z.object({ reason: z.enum(["fullscreen_exit", "tab_hidden", "window_blur", "other"]) }).parse(req.body);
  const a = await owned(req, req.params.id);
  if (a.status === "in_progress") {
    a.status = "violated";
    a.violation = { reason, at: new Date() };
    a.completedAt = new Date();
    await a.save();
    await append(req.user!.id, "assessment.violation", { id: String(a._id), reason });
  }
  res.json({ status: a.status });
});

type AssessmentDoc = InstanceType<typeof Assessment>;
async function resultOf(a: AssessmentDoc, uid: Types.ObjectId) {
  let unlocked: { driveId: string } | null = null;
  if (a.status === "passed" && a.kind === "qualifier" && a.driveId) {
    const drive = await Drive.findById(a.driveId);
    if (drive && matchFor(await loadStudentContext(uid), drive).tab === "ready") unlocked = { driveId: String(drive._id) };
  }
  return {
    status: a.status,
    kind: a.kind,
    percent: a.percent ?? 0,
    perSkill: a.perSkill.map((s) => ({ skill: s.skill, correct: s.correct, total: s.total, passed: s.passed })),
    passedSkills: a.passedSkills,
    nowVerified: a.passedSkills,
    unlocked,
    review: a.questions.map((q, i) => ({ skill: q.skill, text: q.text, code: q.code ?? "", options: q.options, yourAnswer: a.answers[i] != null && a.answers[i] >= 0 ? a.answers[i] : null, answerIndex: q.answerIndex, explanation: q.explanation ?? "" })),
  };
}

assessmentRouter.post("/me/assessments/:id/submit", async (req, res) => {
  const { answers } = z.object({ answers: z.array(z.number().int().min(0).max(3).nullable()).max(40) }).parse(req.body);
  const uid = oid(req.user!.id);
  const a = await owned(req, req.params.id);
  if (a.status === "passed" || a.status === "failed") return res.json(await resultOf(a, uid)); // a repeat submit returns the stored result
  if (a.status !== "in_progress") {
    throw new AppError(409, "test_ended", a.status === "violated" ? "This test ended because you left full screen or switched tab. Prepare a new one." : `This test has already ended (${a.status}). Prepare a new one.`);
  }
  if (a.expiresAt && Date.now() > a.expiresAt.getTime() + 20_000) {
    a.status = "expired";
    a.completedAt = new Date();
    await a.save();
    throw new AppError(409, "time_up", "Time is up. Prepare a new test with new questions.");
  }
  const graded = gradeAssessment(a.kind as "bundle" | "qualifier", a.questions.map((q, i) => ({ skill: q.skill!, correct: answers[i] === q.answerIndex })), a.skills);
  a.answers = a.questions.map((_, i) => answers[i] ?? -1);
  a.set("perSkill", graded.perSkill);
  a.percent = graded.percent;
  a.passedSkills = graded.passedSkills;
  a.status = graded.passed ? "passed" : "failed";
  a.completedAt = new Date();
  await a.save();

  if (graded.passedSkills.length) {
    // A verified skill that was not on the profile yet is added to it, like a passed skill test.
    const profile = await ensureProfile(uid);
    const missing = graded.passedSkills.filter((s) => !profile.skills.some((p) => sameSkill(p.name, s)));
    if (missing.length) {
      profile.set("skills", [...profile.skills, ...missing.map((name) => ({ name, category: categoryOf(name), addedAt: new Date() }))]);
      await profile.save();
    }
  }
  await append(req.user!.id, graded.passed ? "assessment.passed" : "assessment.failed", { id: String(a._id), kind: a.kind, percent: graded.percent, verified: graded.passedSkills });
  res.json(await resultOf(a, uid));
});
