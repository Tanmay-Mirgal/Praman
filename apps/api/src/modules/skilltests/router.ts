import { randomInt } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { Types } from "mongoose";
import { SKILL_CATALOG, SKILL_TEST, canonicalLabel, categoryOf, normSkill, roleSkills, sameSkill } from "@praman/shared";
import { SkillTest, User } from "../../db/models";
import { config } from "../../config";
import { requireAuth } from "../../middleware/auth";
import { requireRole } from "../../middleware/rbac";
import { AppError, notFound, parseObjectId } from "../../util/errors";
import { generateJson, hasLiveModel } from "../../ai/nvidia";
import { skillTestPrompt } from "../../ai/prompts";
import { append } from "../audit/audit";
import { assessmentsFor, ensureProfile, skillViews } from "../profile/service";

/**
 * Per-skill AI tests. Separate from the mock interview. 10 multiple-choice questions, 12 minutes, 80% to pass.
 * Passing verifies the skill (see skillStatus, source "skilltest") and earns a badge. A failed, abandoned or expired
 * attempt is a retest with brand-new questions. Answers never leave the server until the attempt has ended.
 * Leaving full screen or switching tab is reported by the browser and ends the attempt on the server.
 *
 * Writing 10 questions takes the model a while, so the paper is written ahead of time ("prepared") while the student
 * reads the rules. The 12-minute clock starts only when the student starts the test.
 */
export const skillTestRouter = Router();
skillTestRouter.use(["/me/skill-tests", "/me/badges"], requireAuth, requireRole("student"));

const questionsSchema = z.object({
  questions: z
    .array(
      z.object({
        text: z.string().min(8).max(1200),
        code: z.string().max(3000).optional().default(""),
        options: z.array(z.string().min(1).max(300)).length(4),
        answerIndex: z.number().int().min(0).max(3),
        explanation: z.string().max(500).default(""),
      }),
    )
    .min(1)
    .max(20),
});

function shuffled<T>(items: T[]): T[] {
  const r = [...items];
  for (let i = r.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [r[i], r[j]] = [r[j], r[i]];
  }
  return r;
}

/** Models sometimes double-escape line breaks ("\\n" as two characters). If there is no real line break, turn them back. */
const clean = (s: string) => (s.includes("\n") ? s : s.replace(/\\r\\n|\\n/g, "\n").replace(/\\t/g, "  ")).trim();

const oid = (id: string) => new Types.ObjectId(id);
const PREPARED_FRESH_MS = 30 * 60 * 1000;

function assertCanWrite(label: string) {
  if ((config.aiCacheOnly || !hasLiveModel()) && normSkill(label) !== "sql") {
    throw new AppError(503, "ai_unavailable", "Skill tests are written by the AI model, which is not connected on this server yet.");
  }
}

function validLabel(skill: string): string {
  const label = canonicalLabel(skill);
  if (!SKILL_CATALOG.some((c) => c.label === label)) throw new AppError(400, "unknown_skill", "Pick a skill from the list to take its test");
  return label;
}

async function writePaper(uid: Types.ObjectId, label: string) {
  const earlier = await SkillTest.find({ userId: uid, skill: label, status: { $ne: "prepared" } }).sort({ createdAt: -1 }).limit(3).lean();
  const attemptNo = (await SkillTest.countDocuments({ userId: uid, skill: label, status: { $ne: "prepared" } })) + 1;
  const avoid = earlier.flatMap((e) => e.questions.map((q) => (q.text ?? "").slice(0, 120)));
  const ai = await generateJson("skilltest", skillTestPrompt(label, SKILL_TEST.questions, attemptNo, avoid), questionsSchema, { skill: label });

  const seen = new Set<string>();
  const usable = ai.data.questions.filter((q) => {
    const key = `${q.text} ${q.code}`.trim().toLowerCase();
    if (seen.has(key) || new Set(q.options.map((o) => o.trim().toLowerCase())).size !== 4) return false;
    seen.add(key);
    return true;
  });
  if (usable.length < 8) throw new AppError(502, "ai_invalid", "The AI did not return enough usable questions. Please try again.");
  const questions = shuffled(usable)
    .slice(0, SKILL_TEST.questions)
    .map((q) => {
      const order = shuffled([0, 1, 2, 3]);
      return {
        text: clean(q.text),
        code: clean(q.code ?? ""),
        options: order.map((i) => clean(q.options[i])),
        answerIndex: order.indexOf(q.answerIndex),
        explanation: q.explanation,
      };
    });
  return { questions, attemptNo, source: ai.source === "fixture" ? ("template" as const) : ("ai" as const) };
}

// One paper being written per student and skill at a time, so "prepare" and "start" never write it twice.
const writing = new Map<string, Promise<InstanceType<typeof SkillTest>>>();

function ensurePrepared(uid: Types.ObjectId, label: string): Promise<InstanceType<typeof SkillTest>> {
  const key = `${uid}:${normSkill(label)}`;
  const running = writing.get(key);
  if (running) return running;
  const job = (async () => {
    const fresh = await SkillTest.findOne({ userId: uid, skill: label, status: "prepared", createdAt: { $gt: new Date(Date.now() - PREPARED_FRESH_MS) } });
    if (fresh) return fresh;
    await SkillTest.deleteMany({ userId: uid, skill: label, status: "prepared" });
    const paper = await writePaper(uid, label);
    return SkillTest.create({
      userId: uid,
      skill: label,
      attemptNo: paper.attemptNo,
      questions: paper.questions,
      total: paper.questions.length,
      status: "prepared",
      source: paper.source,
      expiresAt: new Date(Date.now() + SKILL_TEST.minutes * 60 * 1000),
    });
  })().finally(() => writing.delete(key));
  writing.set(key, job);
  return job;
}

skillTestRouter.get("/me/skill-tests", async (req, res) => {
  const uid = oid(req.user!.id);
  const [profile, user, attempts, assessments] = await Promise.all([
    ensureProfile(uid),
    User.findById(uid).lean(),
    SkillTest.find({ userId: uid, status: { $ne: "prepared" } }).select("skill status percent completedAt createdAt").lean(),
    assessmentsFor(uid),
  ]);
  const views = skillViews(profile, assessments);
  const names: string[] = [];
  for (const n of [...views.map((v) => v.name), ...(user?.targetRole ? roleSkills(user.targetRole) : [])]) {
    if (!names.some((x) => sameSkill(x, n))) names.push(n);
  }
  res.json({
    passPercent: SKILL_TEST.passPercent,
    questions: SKILL_TEST.questions,
    minutes: SKILL_TEST.minutes,
    skills: names.map((name) => {
      const mine = attempts.filter((a) => sameSkill(a.skill, name));
      const graded = mine.filter((a) => a.status === "passed" || a.status === "failed");
      const view = views.find((v) => sameSkill(v.name, name));
      return {
        name,
        category: categoryOf(name),
        onProfile: Boolean(view),
        status: view?.status ?? null,
        bestPercent: graded.length ? Math.max(...graded.map((a) => a.percent ?? 0)) : null,
        passed: mine.some((a) => a.status === "passed"),
        attempts: mine.length,
      };
    }),
    catalog: SKILL_CATALOG.map((c) => c.label),
  });
});

// Starts writing the paper in the background (the student is still reading the rules). Failures are retried by "start".
skillTestRouter.post("/me/skill-tests/prepare", async (req, res) => {
  const { skill } = z.object({ skill: z.string().trim().min(1).max(60) }).parse(req.body);
  const label = validLabel(skill);
  assertCanWrite(label);
  void ensurePrepared(oid(req.user!.id), label).catch((e) => console.warn("[skilltest] prepare failed:", e instanceof Error ? e.message : e));
  res.status(202).json({ ok: true });
});

skillTestRouter.post("/me/skill-tests/start", async (req, res) => {
  const { skill } = z.object({ skill: z.string().trim().min(1).max(60) }).parse(req.body);
  const label = validLabel(skill);
  const uid = oid(req.user!.id);

  // Only one live attempt at a time. Starting again (or reloading mid-test) closes the old one as abandoned.
  await SkillTest.updateMany({ userId: uid, status: "in_progress" }, { $set: { status: "violated", violation: { reason: "restarted", at: new Date() }, completedAt: new Date() } });

  assertCanWrite(label);
  const attempt = await ensurePrepared(uid, label);
  const now = new Date();
  attempt.status = "in_progress";
  attempt.startedAt = now;
  attempt.expiresAt = new Date(now.getTime() + SKILL_TEST.minutes * 60 * 1000); // the clock starts now, not when the paper was written
  await attempt.save();
  await append(req.user!.id, "skilltest.started", { skill: label, attemptNo: attempt.attemptNo, source: attempt.source });
  res.status(201).json({
    id: String(attempt._id),
    skill: label,
    attemptNo: attempt.attemptNo,
    minutes: SKILL_TEST.minutes,
    expiresAt: attempt.expiresAt,
    questions: attempt.questions.map((q) => ({ text: q.text, code: q.code ?? "", options: q.options })),
  });
});

// The browser reports leaving full screen / switching tab. The server ends the attempt, so a modified client cannot undo it.
skillTestRouter.post("/me/skill-tests/:id/violation", async (req, res) => {
  const { reason } = z.object({ reason: z.enum(["fullscreen_exit", "tab_hidden", "window_blur", "other"]) }).parse(req.body);
  const a = await SkillTest.findOne({ _id: parseObjectId(req.params.id, "Test"), userId: oid(req.user!.id) });
  if (!a) throw notFound("Test");
  if (a.status === "in_progress") {
    a.status = "violated";
    a.violation = { reason, at: new Date() };
    a.completedAt = new Date();
    await a.save();
    await append(req.user!.id, "skilltest.violation", { skill: a.skill, attemptNo: a.attemptNo, reason });
  }
  res.json({ status: a.status });
});

skillTestRouter.post("/me/skill-tests/:id/submit", async (req, res) => {
  const { answers } = z.object({ answers: z.array(z.number().int().min(0).max(3).nullable()).max(30) }).parse(req.body);
  const uid = oid(req.user!.id);
  const a = await SkillTest.findOne({ _id: parseObjectId(req.params.id, "Test"), userId: uid });
  if (!a) throw notFound("Test");
  if (a.status !== "in_progress") {
    throw new AppError(409, "test_ended", a.status === "violated" ? "This test ended because you left full screen or switched tab. Start a retest." : `This test has already ended (${a.status}). Start a retest.`);
  }
  if (Date.now() > a.expiresAt.getTime() + 20_000) {
    a.status = "expired";
    a.completedAt = new Date();
    await a.save();
    throw new AppError(409, "time_up", "Time is up. Start a retest with new questions.");
  }

  const total = a.questions.length;
  const correct = a.questions.reduce((n, q, i) => n + (answers[i] === q.answerIndex ? 1 : 0), 0);
  const percent = total ? Math.round((correct / total) * 100) : 0;
  const passed = percent >= SKILL_TEST.passPercent;
  a.answers = a.questions.map((_, i) => answers[i] ?? -1);
  a.correct = correct;
  a.total = total;
  a.percent = percent;
  a.status = passed ? "passed" : "failed";
  a.completedAt = new Date();
  await a.save();

  if (passed) {
    // The skill is added to the profile if it was not there yet, and it is Verified: no matching project needed.
    const profile = await ensureProfile(uid);
    if (!profile.skills.some((s) => sameSkill(s.name, a.skill))) {
      profile.set("skills", [...profile.skills, { name: a.skill, category: categoryOf(a.skill), addedAt: new Date() }]);
      await profile.save();
    }
  }
  await append(req.user!.id, passed ? "skilltest.passed" : "skilltest.failed", { skill: a.skill, attemptNo: a.attemptNo, percent });

  res.json({
    status: a.status,
    percent,
    correct,
    total,
    passPercent: SKILL_TEST.passPercent,
    skill: a.skill,
    badge: passed ? { skill: a.skill, percent, earnedAt: a.completedAt } : null,
    review: a.questions.map((q, i) => ({ text: q.text, code: q.code ?? "", options: q.options, yourAnswer: answers[i] ?? null, answerIndex: q.answerIndex, explanation: q.explanation ?? "" })),
  });
});

skillTestRouter.get("/me/badges", async (req, res) => {
  const uid = oid(req.user!.id);
  const [passed, all] = await Promise.all([
    SkillTest.find({ userId: uid, status: "passed" }).sort({ completedAt: 1 }).lean(),
    SkillTest.find({ userId: uid, status: { $nin: ["in_progress", "prepared"] } }).select("skill").lean(),
  ]);
  const badges = new Map<string, { skill: string; category: string; percent: number; earnedAt: Date | undefined; attempts: number }>();
  for (const t of passed) {
    const key = normSkill(t.skill);
    const prev = badges.get(key);
    if (!prev) badges.set(key, { skill: t.skill, category: categoryOf(t.skill), percent: t.percent ?? 0, earnedAt: t.completedAt ?? undefined, attempts: all.filter((x) => sameSkill(x.skill, t.skill)).length });
    else prev.percent = Math.max(prev.percent, t.percent ?? 0);
  }
  const list = [...badges.values()].sort((a, b) => (b.earnedAt?.getTime() ?? 0) - (a.earnedAt?.getTime() ?? 0));
  res.json({ total: list.length, badges: list });
});
