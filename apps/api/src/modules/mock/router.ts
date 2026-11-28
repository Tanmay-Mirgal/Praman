import { Router } from "express";
import { z } from "zod";
import { Types } from "mongoose";
import {
  MACHINE_POINTS_PER_PROBLEM,
  buildReport,
  scoreAptitude,
  scoreMachine,
  selectQuestions,
  type MockReport,
} from "@praman/shared";
import { ApprovalItem, MockAttempt, MockQuestion, Skill, TargetRole, User } from "../../db/models";
import { requireAuth } from "../../middleware/auth";
import { requireRole } from "../../middleware/rbac";
import { AppError, notFound, parseObjectId } from "../../util/errors";
import { append } from "../audit/audit";
import { generateJson } from "../../ai/nvidia";
import { mockGradePrompt, mockQuestionsPrompt } from "../../ai/prompts";

/**
 * Mock Drive: practice only. Results are never used for eligibility or skill verification.
 * Round 1 aptitude (server scored), Round 2 machine test (tests run in the student's browser worker,
 * self-reported, clamped to the real test count), Round 3 interview (AI questions + AI grading).
 */
export const mockRouter = Router();
mockRouter.use(requireAuth);

const APTITUDE_COUNT = 30;
const MACHINE_COUNT = 2;
const INTERVIEW_COUNT = 5;
const INTERVIEW_MAX = 5;

const questionSchema = z.object({ questions: z.array(z.object({ text: z.string().min(5), topic: z.string().min(1) })).min(1).max(8) });
const gradeSchema = z.object({
  score: z.number().min(0).max(INTERVIEW_MAX),
  weakTopics: z.array(z.string()).max(5),
  feedback: z.string().max(600),
});

async function ownAttempt(userId: string, id: string) {
  const a = await MockAttempt.findOne({ _id: parseObjectId(id, "Attempt"), userId: new Types.ObjectId(userId) });
  if (!a) throw notFound("Attempt");
  return a;
}

async function view(a: InstanceType<typeof MockAttempt>) {
  const [apt, mach] = await Promise.all([
    MockQuestion.find({ _id: { $in: a.aptitudeIds } }).lean(),
    MockQuestion.find({ _id: { $in: a.machineIds } }).lean(),
  ]);
  const aptById = new Map(apt.map((q) => [String(q._id), q]));
  const machById = new Map(mach.map((q) => [String(q._id), q]));
  return {
    id: a._id,
    attemptNo: a.attemptNo,
    roleTitle: a.roleTitle,
    status: a.status,
    aptitude: a.aptitudeIds
      .map((id) => aptById.get(String(id)))
      .filter(Boolean)
      .map((q) => ({ id: q!._id, topic: q!.topic, text: q!.text, options: q!.options })),
    machine: a.machineIds
      .map((id) => machById.get(String(id)))
      .filter(Boolean)
      .map((q) => ({ id: q!._id, topic: q!.topic, text: q!.text, fnName: q!.fnName, starter: q!.starter, tests: q!.tests })),
    interview: {
      questions: a.interview?.questions ?? [],
      graded: (a.interview?.grades?.length ?? 0) > 0,
    },
    done: { aptitude: Boolean((a.rounds as Record<string, unknown>)?.aptitude), machine: Boolean((a.rounds as Record<string, unknown>)?.machine), interview: (a.interview?.grades?.length ?? 0) > 0 },
    report: a.report ?? null,
    pointsPerProblem: MACHINE_POINTS_PER_PROBLEM,
  };
}

// ---- student ----
mockRouter.post("/mock/start", requireRole("student"), async (req, res) => {
  const body = z.object({ roleId: z.string().optional() }).parse(req.body ?? {});
  const uid = req.user!.id;
  const me = await User.findById(uid).lean();
  const roleId = body.roleId ?? (me?.targetRoleId ? String(me.targetRoleId) : undefined);
  const role = roleId ? await TargetRole.findById(parseObjectId(roleId, "Role")).lean() : null;

  const [apt, mach] = await Promise.all([
    MockQuestion.find({ kind: "aptitude", status: "approved" }).lean(),
    MockQuestion.find({ kind: "machine", status: "approved" }).lean(),
  ]);
  if (apt.length < 5 || mach.length < 1) throw new AppError(409, "bank_empty", "The question bank is not ready yet. Ask your placement officer.");
  const attemptNo = (await MockAttempt.countDocuments({ userId: new Types.ObjectId(uid) })) + 1;
  const a = await MockAttempt.create({
    userId: new Types.ObjectId(uid),
    roleId: role?._id,
    roleTitle: role?.title ?? "General",
    attemptNo,
    aptitudeIds: selectQuestions(apt, APTITUDE_COUNT, uid, attemptNo, "apt").map((q) => q._id),
    machineIds: selectQuestions(mach, MACHINE_COUNT, uid, attemptNo, "mach").map((q) => q._id),
  });
  await append(uid, "mock.started", { attemptId: String(a._id), attemptNo });
  res.status(201).json({ attempt: await view(a) });
});

mockRouter.get("/me/mock", requireRole("student"), async (req, res) => {
  const items = await MockAttempt.find({ userId: new Types.ObjectId(req.user!.id) }).sort({ createdAt: -1 }).lean();
  res.json({
    attempts: items.map((a) => ({
      id: a._id,
      attemptNo: a.attemptNo,
      roleTitle: a.roleTitle,
      status: a.status,
      percent: (a.report as MockReport | undefined)?.percent ?? null,
      completedAt: a.completedAt ?? null,
    })),
  });
});

mockRouter.get("/mock/attempts/:id", requireRole("student"), async (req, res) => {
  res.json({ attempt: await view(await ownAttempt(req.user!.id, req.params.id)) });
});

mockRouter.post("/mock/attempts/:id/aptitude", requireRole("student"), async (req, res) => {
  const { answers } = z.object({ answers: z.array(z.number().int().min(0).max(5).nullable()).max(100) }).parse(req.body);
  const a = await ownAttempt(req.user!.id, req.params.id);
  if (a.status === "completed") throw new AppError(409, "completed", "This attempt is already complete");
  if ((a.rounds as Record<string, unknown>)?.aptitude) throw new AppError(409, "round_done", "Round 1 was already submitted");
  const qs = await MockQuestion.find({ _id: { $in: a.aptitudeIds } }).lean();
  const byId = new Map(qs.map((q) => [String(q._id), q]));
  const ordered = a.aptitudeIds.map((id) => byId.get(String(id))!).filter(Boolean);
  const scored = scoreAptitude(
    ordered.map((q) => ({ id: String(q._id), topic: q.topic, answerIndex: q.answerIndex ?? -1 })),
    answers,
  );
  a.set("rounds", { ...(a.rounds as object), aptitude: scored });
  await a.save();
  await append(req.user!.id, "mock.round_submitted", { attemptId: String(a._id), round: "aptitude", score: scored.score });
  res.json({ score: scored.score, total: scored.total });
});

mockRouter.post("/mock/attempts/:id/machine", requireRole("student"), async (req, res) => {
  const { results } = z
    .object({ results: z.array(z.object({ problemId: z.string(), passed: z.number().int().min(0).max(100000) })).max(10) })
    .parse(req.body);
  const a = await ownAttempt(req.user!.id, req.params.id);
  if (a.status === "completed") throw new AppError(409, "completed", "This attempt is already complete");
  if ((a.rounds as Record<string, unknown>)?.machine) throw new AppError(409, "round_done", "Round 2 was already submitted");
  const qs = await MockQuestion.find({ _id: { $in: a.machineIds } }).lean();
  const scored = scoreMachine(
    qs.map((q) => ({ id: String(q._id), topic: q.topic, testCount: q.tests.length })),
    results,
  );
  a.set("rounds", { ...(a.rounds as object), machine: scored });
  await a.save();
  await append(req.user!.id, "mock.round_submitted", { attemptId: String(a._id), round: "machine", score: scored.score, selfReported: true });
  res.json({ score: scored.score, total: scored.total });
});

mockRouter.post("/mock/attempts/:id/interview/start", requireRole("student"), async (req, res) => {
  const a = await ownAttempt(req.user!.id, req.params.id);
  if (a.status === "completed") throw new AppError(409, "completed", "This attempt is already complete");
  if (!a.interview?.questions?.length) {
    const role = a.roleId ? await TargetRole.findById(a.roleId).lean() : null;
    const skills = role ? (await Skill.find({ _id: { $in: role.requiredSkillIds } }).lean()).map((s) => s.label) : [];
    const ai = await generateJson("mock_questions", mockQuestionsPrompt(a.roleTitle ?? "General", skills), questionSchema, {
      roleTitle: a.roleTitle ?? "General",
      skillLabels: skills,
    });
    const qs = ai.data.questions.slice(0, INTERVIEW_COUNT);
    a.set("interview", { questions: qs, answers: [], grades: [], reviewStatus: "pending" });
    await a.save();
    const me = await User.findById(req.user!.id).lean();
    await ApprovalItem.create({
      kind: "interview_questions",
      refId: a._id,
      payload: { studentName: me?.name, roleTitle: a.roleTitle, questions: qs, model: ai.model },
    });
    await append(req.user!.id, "mock.interview_generated", { attemptId: String(a._id), model: ai.model, promptHash: ai.promptHash });
  }
  res.json({ questions: a.interview!.questions });
});

mockRouter.post("/mock/attempts/:id/interview", requireRole("student"), async (req, res) => {
  const { answers } = z.object({ answers: z.array(z.string().max(2000)).max(10) }).parse(req.body);
  const a = await ownAttempt(req.user!.id, req.params.id);
  if (a.status === "completed") throw new AppError(409, "completed", "This attempt is already complete");
  const questions = a.interview?.questions ?? [];
  if (!questions.length) throw new AppError(409, "not_started", "Start the interview round first");

  const grades = [];
  for (let i = 0; i < questions.length; i++) {
    const answer = (answers[i] ?? "").trim();
    if (!answer) {
      grades.push({ score: 0, weakTopics: [questions[i].topic ?? "unanswered"], feedback: "No answer given." });
      continue;
    }
    const ai = await generateJson("mock_grade", mockGradePrompt(questions[i].text ?? "", answer), gradeSchema, {
      answer,
      question: questions[i].text ?? "",
    });
    grades.push({ ...ai.data, score: Math.round(ai.data.score) });
  }
  const rounds = (a.rounds ?? {}) as { aptitude?: ReturnType<typeof scoreAptitude>; machine?: ReturnType<typeof scoreMachine> };
  const interviewScore = grades.reduce((s, g) => s + g.score, 0);
  const report = buildReport({
    aptitude: rounds.aptitude ?? null,
    machine: rounds.machine ?? null,
    interview: {
      score: interviewScore,
      total: questions.length * INTERVIEW_MAX,
      weakTopics: [...new Set(grades.flatMap((g) => g.weakTopics))],
      feedback: grades.map((g) => g.feedback).filter(Boolean),
    },
  });
  a.set("interview.answers", answers);
  a.set("interview.grades", grades);
  a.set("report", report);
  a.status = "completed";
  a.completedAt = new Date();
  await a.save();
  await append(req.user!.id, "mock.completed", { attemptId: String(a._id), percent: report.percent });
  res.json({ report });
});

// ---- officer: question bank + class-level reports ----
const officer = requireRole("officer");

mockRouter.get("/mock/bank", officer, async (_req, res) => {
  const items = await MockQuestion.find().sort({ kind: 1, topic: 1, createdAt: 1 }).lean();
  res.json({ items, counts: { aptitude: items.filter((q) => q.kind === "aptitude").length, machine: items.filter((q) => q.kind === "machine").length } });
});

const bankSchema = z.object({
  topic: z.string().min(1).max(40),
  text: z.string().min(5).max(500),
  options: z.array(z.string().min(1).max(200)).length(4),
  answerIndex: z.number().int().min(0).max(3),
});

mockRouter.post("/mock/bank", officer, async (req, res) => {
  const body = bankSchema.parse(req.body);
  const q = await MockQuestion.create({ kind: "aptitude", ...body, status: "approved" });
  await append(req.user!.id, "mock.bank_added", { questionId: String(q._id), topic: body.topic });
  res.status(201).json({ question: q });
});

mockRouter.patch("/mock/bank/:id", officer, async (req, res) => {
  const { status } = z.object({ status: z.enum(["approved", "pending"]) }).parse(req.body);
  const q = await MockQuestion.findById(parseObjectId(req.params.id, "Question"));
  if (!q) throw notFound("Question");
  q.status = status;
  await q.save();
  await append(req.user!.id, "mock.bank_status", { questionId: String(q._id), status });
  res.json({ question: q });
});

mockRouter.get("/mock/reports", officer, async (_req, res) => {
  const attempts = await MockAttempt.find({ status: "completed" }).lean();
  const users = await User.find({ _id: { $in: attempts.map((a) => a.userId) } }).select("name branch").lean();
  const name = new Map(users.map((u) => [String(u._id), u]));
  const reports = attempts.map((a) => ({ a, r: a.report as MockReport }));

  const avg = (xs: number[]) => (xs.length ? Math.round((xs.reduce((s, x) => s + x, 0) / xs.length) * 10) / 10 : null);
  const roundAvg = (k: "aptitude" | "machine" | "interview") =>
    avg(reports.filter((x) => x.r.rounds[k]).map((x) => (x.r.rounds[k]!.score / x.r.rounds[k]!.total) * 100));

  const topics = new Map<string, number>();
  for (const { r } of reports) for (const t of r.weakTopics) topics.set(t, (topics.get(t) ?? 0) + 1);

  // latest attempt per student -> who needs help; first vs latest -> improvement
  const byStudent = new Map<string, typeof reports>();
  for (const x of reports) {
    const k = String(x.a.userId);
    byStudent.set(k, [...(byStudent.get(k) ?? []), x].sort((p, q) => p.a.attemptNo - q.a.attemptNo));
  }
  const needsHelp = [...byStudent.entries()]
    .map(([id, list]) => ({ id, name: name.get(id)?.name ?? "Student", branch: name.get(id)?.branch ?? "", percent: list[list.length - 1].r.percent, weakTopics: list[list.length - 1].r.weakTopics }))
    .filter((s) => s.percent < 45)
    .sort((p, q) => p.percent - q.percent)
    .slice(0, 20);
  const improvement = [...byStudent.entries()]
    .filter(([, list]) => list.length >= 2)
    .map(([id, list]) => ({ id, name: name.get(id)?.name ?? "Student", first: list[0].r.percent, latest: list[list.length - 1].r.percent }));

  res.json({
    attempts: reports.length,
    students: byStudent.size,
    averages: { aptitude: roundAvg("aptitude"), machine: roundAvg("machine"), interview: roundAvg("interview"), overall: avg(reports.map((x) => x.r.percent)) },
    topWeakTopics: [...topics.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([topic, students]) => ({ topic, students })),
    needsHelp,
    improvement,
  });
});
