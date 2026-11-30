import { Router, type RequestHandler } from "express";
import { z } from "zod";
import { Types } from "mongoose";
import {
  AIMOCK_CONFIG_SCHEMA,
  AIMOCK_DIFFICULTIES,
  AIMOCK_LANGUAGES,
  AIMOCK_LENGTHS,
  AIMOCK_ROLES,
  DEFAULT_SCORING,
  PERSONAS,
  canTransition,
  isActiveState,
  personaById,
  roundOfState,
  type SessionState,
} from "@praman/shared";
import { AiMockChallenge, AiMockEvaluation, AiMockMessage, AiMockQuestion, AiMockReport, AiMockResponse, AiMockSession, AiMockSubmission } from "../../db/models";
import { config } from "../../config";
import { tenantIdOf } from "../../db/tenantPlugin";
import { requireAuth } from "../../middleware/auth";
import { requireRole } from "../../middleware/rbac";
import { AppError, notFound, parseObjectId } from "../../util/errors";
import { append } from "../audit/audit";
import { aptitudeReview, aptitudeView, saveAnswer, submitAptitude } from "./aptitude";
import { LIMITS, assertCodingOpen, challengeInput, codingView, evaluateSubmission, finishCoding, runPublic, saveDraft, settleCoding, submitFinal, submissionView } from "./coding";
import { buildInterviewContext, recommendFromContext } from "./context";
import { avatarPreviews } from "./avatar";
import { assertSandboxWorks, executorStatus, requireExecutor } from "./executor";
import type { AiMockLanguage } from "@praman/shared";
import { startEvaluation } from "./evaluation";
import { endInterviewRest } from "./interview";
import { llmConfigured } from "./llm";
import { settleSession, startAptitudeAnalysis, startAptitudeGeneration, startCodingGeneration } from "./lifecycle";
import { newExpiry, ownSession, runJob, transition, type SessionDoc } from "./session";
import { speechStatus } from "./speech";
import { baseMime, deleteRecording, DRAIN_SLACK_BYTES, MAX_RECORDING_BYTES, openRecording, recordingInfo, RECORDING_MIMES, saveRecording } from "./recording";
import { signTicket, WS_PATH } from "./ws";

export const aiMockRouter = Router();
aiMockRouter.use(requireAuth, requireRole("student"));

// ---------------------------------------------------------------- rate limiting (per student, per bucket)

const hits = new Map<string, number[]>();
const limit =
  (bucket: string, max: number, windowMs = 60_000): RequestHandler =>
  (req, _res, next) => {
    const key = `${req.user!.id}:${bucket}`;
    const now = Date.now();
    const arr = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
    if (arr.length >= max) return next(new AppError(429, "rate_limited", "Too many requests. Please slow down and try again shortly."));
    arr.push(now);
    hits.set(key, arr);
    if (hits.size > 5000) for (const [k, v] of hits) if (!v.some((t) => now - t < windowMs)) hits.delete(k);
    next();
  };
/** Test hook. */
export const resetRateLimits = (): void => hits.clear();

const general = limit("general", 240);
aiMockRouter.use(general);

// ---------------------------------------------------------------- views

const NEXT: Partial<Record<SessionState, { kind: string; label: string }>> = {
  CREATED: { kind: "start_aptitude", label: "Start Round 1" },
  GENERATING_APTITUDE: { kind: "wait", label: "Preparing your aptitude assessment" },
  APTITUDE_IN_PROGRESS: { kind: "continue_aptitude", label: "Continue Round 1" },
  APTITUDE_COMPLETED: { kind: "start_coding", label: "Start Round 2" },
  GENERATING_CODING_TEST: { kind: "wait", label: "Preparing your coding challenges" },
  CODING_IN_PROGRESS: { kind: "continue_coding", label: "Continue Round 2" },
  CODING_COMPLETED: { kind: "open_lobby", label: "Go to the interview lobby" },
  INTERVIEW_LOBBY: { kind: "enter_lobby", label: "Enter the interview lobby" },
  INTERVIEW_IN_PROGRESS: { kind: "rejoin_interview", label: "Rejoin the interview" },
  INTERVIEW_COMPLETED: { kind: "wait", label: "Interview finished" },
  EVALUATING: { kind: "wait", label: "Preparing your report" },
  COMPLETED: { kind: "view_report", label: "View your report" },
  FAILED: { kind: "retry", label: "Retry" },
  INTERRUPTED: { kind: "resume", label: "Resume" },
};

function sessionView(s: SessionDoc) {
  const persona = personaById(s.config.persona);
  const apt = s.rounds?.aptitude;
  const cod = s.rounds?.coding;
  const itv = s.rounds?.interview;
  const doneApt = ["APTITUDE_COMPLETED", "GENERATING_CODING_TEST", "CODING_IN_PROGRESS", "CODING_COMPLETED", "INTERVIEW_LOBBY", "INTERVIEW_IN_PROGRESS", "INTERVIEW_COMPLETED", "EVALUATING", "COMPLETED"].includes(s.state);
  const doneCod = ["CODING_COMPLETED", "INTERVIEW_LOBBY", "INTERVIEW_IN_PROGRESS", "INTERVIEW_COMPLETED", "EVALUATING", "COMPLETED"].includes(s.state);
  const doneItv = ["INTERVIEW_COMPLETED", "EVALUATING", "COMPLETED"].includes(s.state);
  const lens = AIMOCK_LENGTHS[s.config.length as keyof typeof AIMOCK_LENGTHS];
  return {
    id: String(s._id),
    hasRecording: Boolean((itv as { recording?: { bytes?: number } } | undefined)?.recording?.bytes),
    state: s.state,
    resumeState: s.resumeState ?? null,
    failedFrom: s.failedFrom ?? null,
    error: s.error ?? null,
    active: s.active,
    config: s.config,
    persona: { id: persona.id, name: persona.name, title: persona.title, interviewType: persona.interviewType },
    currentRound: roundOfState((s.state === "FAILED" || s.state === "INTERRUPTED" ? (s.failedFrom ?? s.resumeState ?? "CREATED") : s.state) as SessionState),
    rounds: {
      aptitude: { status: doneApt ? "done" : s.state === "APTITUDE_IN_PROGRESS" ? "in_progress" : s.state === "GENERATING_APTITUDE" ? "generating" : "pending", percent: apt?.result?.percent ?? null, deadlineAt: apt?.deadlineAt ?? null, questions: apt?.questionCount ?? lens.aptitudeQuestions, minutes: lens.aptitudeMinutes },
      coding: { status: doneCod ? "done" : s.state === "CODING_IN_PROGRESS" ? "in_progress" : s.state === "GENERATING_CODING_TEST" ? "generating" : "pending", percent: cod?.result?.percent ?? null, skipped: Boolean(cod?.skippedAt), deadlineAt: cod?.deadlineAt ?? null, challenges: lens.codingChallenges, minutes: lens.codingMinutes },
      interview: { status: doneItv ? "done" : s.state === "INTERVIEW_IN_PROGRESS" ? "in_progress" : s.state === "INTERVIEW_LOBBY" ? "lobby" : "pending", minutes: Math.round((s.rounds?.interview?.plannedSec ?? lens.interviewMinutes * 60) / 60), elapsedSec: itv?.elapsedSec ?? null, endReason: itv?.endReason ?? null },
    },
    next: NEXT[s.state as SessionState] ?? null,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
    expiresAt: s.expiresAt,
    completedAt: s.completedAt ?? null,
    usage: { llmCalls: s.usage?.llmCalls ?? 0, execRuns: s.usage?.execRuns ?? 0, llmLimit: config.aimock.maxLlmCallsPerSession, execLimit: config.aimock.maxExecRunsPerSession },
  };
}

async function load(req: { user?: { id: string } }, id: string): Promise<SessionDoc> {
  return settleSession(await ownSession(req.user!.id, id));
}

function requireState(s: SessionDoc, ...states: SessionState[]): void {
  if (!states.includes(s.state as SessionState)) throw new AppError(409, "invalid_state", `This step is not available while the interview is ${s.state}.`, { state: s.state });
}

// ---------------------------------------------------------------- meta, recommendation, dashboard

aiMockRouter.get("/meta", async (_req, res) => {
  const ex = await executorStatus();
  const previews = await avatarPreviews(PERSONAS.map((p) => p.id));
  res.json({
    roles: AIMOCK_ROLES,
    difficulties: AIMOCK_DIFFICULTIES,
    languages: AIMOCK_LANGUAGES,
    lengths: AIMOCK_LENGTHS,
    personas: PERSONAS.map((p) => ({ id: p.id, name: p.name, title: p.title, interviewType: p.interviewType, gender: p.gender, avatarUrl: p.avatarUrl, attire: p.attire, room: p.room, avatarPreview: previews[p.id] ?? null })),
    scoring: DEFAULT_SCORING,
    services: {
      ai: { configured: llmConfigured(), provider: "NVIDIA NIM" },
      codeExecution: { configured: ex.configured, reachable: ex.reachable, kind: ex.kind },
      speech: speechStatus(),
      realtime: { websocketPath: WS_PATH },
    },
  });
});

aiMockRouter.get("/recommendation", async (req, res) => {
  const ctx = await buildInterviewContext(req.user!.id, { role: "Software Development Engineer", difficulty: "intermediate" });
  const rec = recommendFromContext(ctx);
  res.json({ ...rec, label: "Suggested from your saved profile and earlier attempts. You can change any of it." });
});

aiMockRouter.get("/dashboard", async (req, res) => {
  const uid = new Types.ObjectId(req.user!.id);
  const [activeRaw, done] = await Promise.all([
    AiMockSession.findOne({ userId: uid, active: true }),
    AiMockSession.find({ userId: uid, state: "COMPLETED" }).sort({ completedAt: -1 }).limit(20).lean(),
  ]);
  const active = activeRaw ? await settleSession(activeRaw) : null;
  const reports = done.length ? await AiMockReport.find({ sessionId: { $in: done.map((d) => d._id) } }).lean() : [];
  const bySession = new Map(reports.map((r) => [String(r.sessionId), r.data as { summary: { overall: number | null; readiness: number | null; rounds: Record<string, number | null>; strongest: string[]; weakest: string[] }; qualification: { status: string } }]));
  const recent = done.map((d) => {
    const r = bySession.get(String(d._id));
    return { id: String(d._id), config: d.config, completedAt: d.completedAt, overall: r?.summary.overall ?? null, readiness: r?.summary.readiness ?? null, rounds: r?.summary.rounds ?? null, qualification: r?.qualification.status ?? null };
  });
  const scored = recent.filter((r) => r.overall !== null);
  const tally = (key: "strongest" | "weakest") => {
    const m = new Map<string, number>();
    for (const r of done.slice(0, 5)) for (const t of bySession.get(String(r._id))?.summary[key] ?? []) m.set(t, (m.get(t) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name, count]) => ({ name, count }));
  };
  res.json({
    active: active && isActiveState(active.state as SessionState) ? sessionView(active) : null,
    stats: {
      completed: done.length,
      averageOverall: scored.length ? Math.round((scored.reduce((a, r) => a + (r.overall as number), 0) / scored.length) * 10) / 10 : null,
      readiness: recent.find((r) => r.readiness !== null)?.readiness ?? null,
      strongest: tally("strongest"),
      weakest: tally("weakest"),
    },
    recent: recent.slice(0, 8),
    trend: [...scored].reverse().slice(-10).map((r) => ({ id: r.id, at: r.completedAt, overall: r.overall, aptitude: r.rounds?.aptitude ?? null, coding: r.rounds?.coding ?? null, interview: r.rounds?.interview ?? null })),
  });
});

aiMockRouter.get("/sessions", async (req, res) => {
  const items = await AiMockSession.find({ userId: new Types.ObjectId(req.user!.id) }).sort({ createdAt: -1 }).limit(50);
  res.json({ sessions: items.map(sessionView) });
});

// ---------------------------------------------------------------- session lifecycle

const createBody = z.object({ config: AIMOCK_CONFIG_SCHEMA, abandonExisting: z.boolean().optional() });

aiMockRouter.post("/sessions", limit("create", 10, 10 * 60_000), async (req, res) => {
  const { config: cfg, abandonExisting } = createBody.parse(req.body);
  const uid = new Types.ObjectId(req.user!.id);
  const existing = await AiMockSession.findOne({ userId: uid, active: true });
  if (existing) {
    const settled = await settleSession(existing);
    if (settled.active) {
      if (!abandonExisting) throw new AppError(409, "active_session_exists", "You already have a mock interview in progress. Resume it or abandon it to start a new one.", { sessionId: String(settled._id), state: settled.state });
      if (!canTransition(settled.state as SessionState, "ABANDONED")) throw new AppError(409, "cannot_abandon", `That interview is ${settled.state} and cannot be abandoned right now.`);
      await transition(settled, settled.state as SessionState, "ABANDONED", {});
    }
  }
  const context = await buildInterviewContext(req.user!.id, cfg);
  let s: SessionDoc;
  try {
    s = await AiMockSession.create({ userId: uid, config: cfg, scoring: DEFAULT_SCORING, context, expiresAt: newExpiry(), "rounds.interview.plannedSec": (cfg.interviewMinutes ?? AIMOCK_LENGTHS[cfg.length].interviewMinutes) * 60 });
  } catch (e) {
    if ((e as { code?: number }).code === 11000) throw new AppError(409, "active_session_exists", "You already have a mock interview in progress.");
    throw e;
  }
  await append(req.user!.id, "aimock.created", { sessionId: String(s._id), role: cfg.role, difficulty: cfg.difficulty });
  res.status(201).json({ session: sessionView(s) });
});

aiMockRouter.get("/sessions/:id", async (req, res) => {
  res.json({ session: sessionView(await load(req, req.params.id)) });
});

aiMockRouter.post("/sessions/:id/abandon", async (req, res) => {
  const s = await load(req, req.params.id);
  if (s.state === "ABANDONED") return res.json({ session: sessionView(s) });
  if (!canTransition(s.state as SessionState, "ABANDONED")) throw new AppError(409, "cannot_abandon", `This interview is ${s.state} and cannot be abandoned.`);
  const next = await transition(s, s.state as SessionState, "ABANDONED", {});
  await append(req.user!.id, "aimock.abandoned", { sessionId: String(s._id) });
  res.json({ session: sessionView(next) });
});

/** FAILED returns to the step that failed; INTERRUPTED returns to where it stopped. */
aiMockRouter.post("/sessions/:id/resume", async (req, res) => {
  const s = await load(req, req.params.id);
  if (s.state === "INTERRUPTED") {
    const to = (s.resumeState ?? "") as SessionState;
    if (!canTransition("INTERRUPTED", to)) throw new AppError(409, "invalid_state", "This interview cannot be resumed.");
    return res.json({ session: sessionView(await transition(s, "INTERRUPTED", to, {})) });
  }
  if (s.state === "FAILED") {
    const to = (s.failedFrom ?? "") as SessionState;
    if (to === "GENERATING_APTITUDE") {
      assertAi();
      const n = await transition(s, "FAILED", to, { error: null });
      startAptitudeGeneration(n);
      return res.status(202).json({ session: sessionView(n) });
    }
    if (to === "GENERATING_CODING_TEST") {
      await assertCodingInfra(s.config.language as AiMockLanguage);
      const n = await transition(s, "FAILED", to, { error: null });
      startCodingGeneration(n);
      return res.status(202).json({ session: sessionView(n) });
    }
    if (to === "EVALUATING") {
      await startEvaluation(s._id, tenantIdOf(s));
      return res.status(202).json({ session: sessionView((await AiMockSession.findById(s._id))!) });
    }
  }
  throw new AppError(409, "invalid_state", `Nothing to resume while the interview is ${s.state}.`);
});

aiMockRouter.delete("/sessions/:id", async (req, res) => {
  const s = await load(req, req.params.id);
  if (isActiveState(s.state as SessionState) && s.state !== "FAILED") throw new AppError(409, "active_session", "Abandon this interview before deleting it.");
  const sid = s._id;
  for (const m of [AiMockQuestion, AiMockResponse, AiMockChallenge, AiMockSubmission, AiMockMessage, AiMockEvaluation, AiMockReport] as const) {
    await (m as unknown as { deleteMany: (f: object) => Promise<unknown> }).deleteMany({ sessionId: sid });
  }
  await deleteRecording(sid);
  await AiMockSession.deleteOne({ _id: sid });
  await append(req.user!.id, "aimock.deleted", { sessionId: String(sid) });
  res.json({ ok: true });
});

function assertAi(): void {
  if (!llmConfigured()) throw new AppError(503, "ai_not_configured", "The AI provider is not configured. Set NVIDIA_API_KEY on the API server.");
}
async function assertCodingInfra(language: AiMockLanguage): Promise<void> {
  assertAi();
  const ex = await executorStatus();
  if (!ex.configured) throw new AppError(503, "executor_not_configured", "The secure code execution service is not configured. Set PISTON_URL (or JUDGE0_URL) on the API server.");
  if (!ex.reachable) throw new AppError(503, "executor_unreachable", "The secure code execution service is not reachable right now. Please try again shortly.");
  await assertSandboxWorks(requireExecutor(), language); // reachable is not enough: prove it can run a program before the student waits on it
}

// ---------------------------------------------------------------- Round 1: aptitude

aiMockRouter.post("/sessions/:id/aptitude/start", limit("gen", 6, 10 * 60_000), async (req, res) => {
  const s = await load(req, req.params.id);
  if (s.state === "GENERATING_APTITUDE" || s.state === "APTITUDE_IN_PROGRESS") return res.json({ session: sessionView(s) }); // idempotent
  requireState(s, "CREATED");
  assertAi();
  const n = await transition(s, "CREATED", "GENERATING_APTITUDE", {});
  startAptitudeGeneration(n);
  res.status(202).json({ session: sessionView(n) });
});

aiMockRouter.get("/sessions/:id/aptitude", async (req, res) => {
  const s = await load(req, req.params.id);
  if (s.state === "APTITUDE_IN_PROGRESS") return res.json({ session: sessionView(s), ...(await aptitudeView(s)) });
  if (s.rounds?.aptitude?.result) return res.json({ session: sessionView(s), submitted: true });
  requireState(s, "APTITUDE_IN_PROGRESS");
});

aiMockRouter.put("/sessions/:id/aptitude/answers/:qid", limit("answer", 400), async (req, res) => {
  const body = z.object({ selected: z.number().int().min(0).max(3).nullable().optional(), marked: z.boolean().optional(), timeSpentSec: z.number().min(0).max(3600).optional() }).parse(req.body);
  const s = await load(req, req.params.id);
  await saveAnswer(s, z.string().max(40).parse(req.params.qid), body);
  res.json({ ok: true });
});

aiMockRouter.post("/sessions/:id/aptitude/submit", async (req, res) => {
  const s = await load(req, req.params.id);
  const { result, first } = await submitAptitude(s, "student");
  if (first) startAptitudeAnalysis((await AiMockSession.findById(s._id))!);
  res.json({ result, alreadySubmitted: !first });
});

/** Results with answers and explanations: only once the round is submitted. */
aiMockRouter.get("/sessions/:id/aptitude/result", async (req, res) => {
  const s = await load(req, req.params.id);
  const result = s.rounds?.aptitude?.result;
  if (!result) throw new AppError(409, "not_submitted", "Submit the aptitude assessment to see the results.");
  const review = await aptitudeReview(s);
  res.json({ result, analysis: s.rounds?.aptitude?.analysis ?? null, review });
});

aiMockRouter.post("/sessions/:id/aptitude/analysis", async (req, res) => {
  const s = await load(req, req.params.id);
  if (!s.rounds?.aptitude?.result) throw new AppError(409, "not_submitted", "Submit the aptitude assessment first.");
  if (s.rounds?.aptitude?.analysis?.status !== "ready") startAptitudeAnalysis(s);
  res.status(202).json({ ok: true });
});

// ---------------------------------------------------------------- Round 2: coding

aiMockRouter.post("/sessions/:id/coding/start", limit("gen", 6, 10 * 60_000), async (req, res) => {
  const s = await load(req, req.params.id);
  if (s.state === "GENERATING_CODING_TEST" || s.state === "CODING_IN_PROGRESS") return res.json({ session: sessionView(s) });
  requireState(s, "APTITUDE_COMPLETED");
  await assertCodingInfra(s.config.language as AiMockLanguage);
  const n = await transition(s, "APTITUDE_COMPLETED", "GENERATING_CODING_TEST", {});
  startCodingGeneration(n);
  res.status(202).json({ session: sessionView(n) });
});

// Round 2 can be skipped only when no code runner is available. With a working runner it stays a normal round.
aiMockRouter.post("/sessions/:id/coding/skip", async (req, res) => {
  const s = await load(req, req.params.id);
  if (s.state === "CODING_COMPLETED" && s.rounds?.coding?.skippedAt) return res.json({ session: sessionView(s) }); // idempotent
  requireState(s, "APTITUDE_COMPLETED");
  const ex = await executorStatus();
  if (ex.configured && ex.reachable) throw new AppError(409, "runner_available", "The code runner is available, so Round 2 cannot be skipped.");
  const n = await transition(s, "APTITUDE_COMPLETED", "CODING_COMPLETED", {
    "rounds.coding.skippedAt": new Date(),
    "rounds.coding.finishedAt": new Date(),
    "rounds.coding.skipReason": ex.configured ? "code_runner_unreachable" : "code_runner_not_configured",
  });
  await append(String(s.userId), "aimock.coding_skipped", { sessionId: String(s._id), reason: ex.configured ? "unreachable" : "not_configured" });
  res.json({ session: sessionView(n) });
});

aiMockRouter.get("/sessions/:id/coding", async (req, res) => {
  const s = await load(req, req.params.id);
  if (!["CODING_IN_PROGRESS", "CODING_COMPLETED", "INTERVIEW_LOBBY", "INTERVIEW_IN_PROGRESS", "INTERVIEW_COMPLETED", "EVALUATING", "COMPLETED"].includes(s.state)) requireState(s, "CODING_IN_PROGRESS");
  res.json({ session: sessionView(s), ...(await codingView(s)), readOnly: s.state !== "CODING_IN_PROGRESS" });
});

async function challengeOf(s: SessionDoc, id: string) {
  const ch = await AiMockChallenge.findOne({ _id: parseObjectId(id, "Challenge"), sessionId: s._id });
  if (!ch) throw notFound("Challenge");
  return ch;
}

aiMockRouter.put("/sessions/:id/coding/:cid/draft", limit("draft", 300), async (req, res) => {
  const { language, code } = challengeInput.parse(req.body);
  const s = await load(req, req.params.id);
  await challengeOf(s, req.params.cid);
  await saveDraft(s, req.params.cid, language, code);
  res.json({ ok: true });
});

aiMockRouter.post("/sessions/:id/coding/:cid/run", limit("run", 30), async (req, res) => {
  const { language, code, stdin } = challengeInput.parse(req.body);
  const s = await load(req, req.params.id);
  const ch = await challengeOf(s, req.params.cid);
  res.json({ run: await runPublic(s, ch, language, code, stdin) });
});

aiMockRouter.post("/sessions/:id/coding/:cid/submit", limit("submit", 12), async (req, res) => {
  const { language, code } = challengeInput.parse(req.body);
  const s = await load(req, req.params.id);
  const ch = await challengeOf(s, req.params.cid);
  const { submission, first } = await submitFinal(s, ch, language, code);
  if (first) {
    runJob(`eval-sub:${submission.id}`, tenantIdOf(s), async () => evaluateSubmission((await AiMockSession.findById(s._id))!, submission.id), async () => undefined);
  }
  res.status(first ? 201 : 200).json({ submission, alreadySubmitted: !first });
});

aiMockRouter.get("/sessions/:id/coding/:cid/submission", async (req, res) => {
  const s = await load(req, req.params.id);
  const ch = await challengeOf(s, req.params.cid);
  const sub = await AiMockSubmission.findOne({ challengeId: ch._id, final: true }).lean();
  res.json({ submission: sub ? { ...submissionView(sub), evaluation: sub.evaluation ?? null } : null });
});

aiMockRouter.post("/sessions/:id/coding/finish", async (req, res) => {
  const s = await load(req, req.params.id);
  if (s.state === "CODING_COMPLETED") return res.json({ session: sessionView(s) }); // idempotent
  requireState(s, "CODING_IN_PROGRESS");
  assertCodingOpenSoft(s);
  res.json({ session: sessionView(await finishCoding(s)) });
});
function assertCodingOpenSoft(s: SessionDoc): void {
  try {
    assertCodingOpen(s);
  } catch (e) {
    if (!(e instanceof AppError && e.code === "time_up")) throw e; // finishing after the timer is fine
  }
}

aiMockRouter.get("/sessions/:id/coding/result", async (req, res) => {
  const s = await load(req, req.params.id);
  if (!["CODING_COMPLETED", "INTERVIEW_LOBBY", "INTERVIEW_IN_PROGRESS", "INTERVIEW_COMPLETED", "EVALUATING", "COMPLETED"].includes(s.state)) throw new AppError(409, "not_finished", "Finish the coding round to see results.");
  const result = await settleCoding(s);
  res.json({ ready: Boolean(result), result });
});

// ---------------------------------------------------------------- Round 3: interview

const CONSENT_VERSION = "2026-12";

aiMockRouter.post("/sessions/:id/interview/lobby", async (req, res) => {
  const s = await load(req, req.params.id);
  if (s.state === "INTERVIEW_LOBBY") return res.json({ session: sessionView(s) });
  requireState(s, "CODING_COMPLETED");
  const n = await transition(s, "CODING_COMPLETED", "INTERVIEW_LOBBY", { "rounds.interview.lobbyAt": new Date() });
  res.json({ session: sessionView(n) });
});

aiMockRouter.get("/sessions/:id/interview/prep", async (req, res) => {
  const s = await load(req, req.params.id);
  requireState(s, "INTERVIEW_LOBBY", "INTERVIEW_IN_PROGRESS", "INTERRUPTED");
  const p = personaById(s.config.persona);
  const lens = AIMOCK_LENGTHS[s.config.length as keyof typeof AIMOCK_LENGTHS];
  res.json({
    session: sessionView(s),
    persona: { id: p.id, name: p.name, title: p.title, interviewType: p.interviewType, attire: p.attire, room: p.room, gender: p.gender, avatarUrl: p.avatarUrl, avatarPreview: (await avatarPreviews([p.id]))[p.id] ?? null },
    minutes: Math.round((s.rounds?.interview?.plannedSec ?? lens.interviewMinutes * 60) / 60),
    speech: speechStatus(),
    aiConfigured: llmConfigured(),
    consentVersion: CONSENT_VERSION,
    resumed: s.state !== "INTERVIEW_LOBBY",
  });
});

const ticketBody = z.object({
  // microphone is false for a chat-only interview (no microphone data is ever accepted then); the transcript consent is always required.
  consent: z.object({ microphone: z.boolean(), storeTranscript: z.literal(true), camera: z.boolean().default(false), recordAudio: z.boolean().default(false) }),
});

/** Consent is recorded here, before any microphone data is accepted. Audio is stored only if the student opts in; video never is. */
aiMockRouter.post("/sessions/:id/interview/ticket", limit("ticket", 20, 10 * 60_000), async (req, res) => {
  const { consent } = ticketBody.parse(req.body);
  const s = await load(req, req.params.id);
  if (s.state === "INTERRUPTED" && s.resumeState === "INTERVIEW_IN_PROGRESS") {
    /* the room resumes it on connect */
  } else requireState(s, "INTERVIEW_LOBBY", "INTERVIEW_IN_PROGRESS");
  assertAi();
  await AiMockSession.updateOne({ _id: s._id }, { $set: { "rounds.interview.consent": { ...consent, version: CONSENT_VERSION, at: new Date() }, lastActiveAt: new Date() } });
  const proto = (req.headers["x-forwarded-proto"] as string | undefined)?.split(",")[0] ?? req.protocol;
  const wsBase = config.aimock.wsPublicUrl || `${proto === "https" ? "wss" : "ws"}://${req.headers.host}`;
  res.json({ ticket: signTicket({ sid: String(s._id), uid: req.user!.id, tid: req.user!.tenantId }), wsUrl: `${wsBase.replace(/\/$/, "")}${WS_PATH}`, expiresInSec: 120 });
});

aiMockRouter.get("/sessions/:id/interview", async (req, res) => {
  const s = await load(req, req.params.id);
  const msgs = await AiMockMessage.find({ sessionId: s._id }).sort({ seq: 1 }).lean();
  res.json({
    session: sessionView(s),
    consent: s.rounds?.interview?.consent ?? null,
    transcript: msgs.map((m) => ({ seq: m.seq, role: m.role, text: m.text, interrupted: m.interrupted })),
    evaluation: s.rounds?.interview?.evaluation ?? null,
  });
});

aiMockRouter.post("/sessions/:id/interview/end", async (req, res) => {
  const s = await load(req, req.params.id);
  if (["INTERVIEW_COMPLETED", "EVALUATING", "COMPLETED"].includes(s.state)) return res.json({ session: sessionView(s) });
  requireState(s, "INTERVIEW_IN_PROGRESS");
  await endInterviewRest(String(s._id), req.user!.id, req.user!.tenantId);
  res.json({ session: sessionView((await AiMockSession.findById(s._id))!) });
});

// ---------------------------------------------------------------- opt-in audio recording

/** Reads and discards a bounded part of a refused upload, then closes the connection after the reply: a refused body is never read in full. */
const refuseUpload = (req: import("express").Request, res: import("express").Response): Promise<void> =>
  new Promise((resolve) => {
    res.setHeader("Connection", "close");
    let seen = 0;
    const done = () => (req.removeAllListeners("data"), resolve());
    req.on("data", (c: Buffer) => (seen += c.length) > MAX_RECORDING_BYTES + DRAIN_SLACK_BYTES && done());
    req.once("end", done);
    req.once("error", done);
    req.once("close", done);
  });

aiMockRouter.put("/sessions/:id/interview/recording", limit("rec", 10, 10 * 60_000), async (req, res) => {
  const s = await load(req, req.params.id);
  requireState(s, "INTERVIEW_IN_PROGRESS", "INTERVIEW_COMPLETED", "EVALUATING", "COMPLETED");
  if (!s.rounds?.interview?.consent?.recordAudio) throw new AppError(409, "recording_not_consented", "Audio recording was not enabled for this interview.");
  const mime = baseMime(req.headers["content-type"]);
  if (!RECORDING_MIMES.includes(mime)) {
    await refuseUpload(req, res);
    throw new AppError(415, "unsupported_media", "Only webm, ogg or mp4 audio can be uploaded.");
  }
  if (Number(req.headers["content-length"] ?? 0) > MAX_RECORDING_BYTES) {
    await refuseUpload(req, res);
    throw new AppError(413, "recording_too_large", "The recording is larger than 25 MB.");
  }
  try {
    res.json(await saveRecording(s, req, mime));
  } catch (e) {
    res.setHeader("Connection", "close"); // the rest of a refused or broken upload is not read
    throw e;
  }
});

aiMockRouter.get("/sessions/:id/interview/recording", async (req, res) => {
  const s = await load(req, req.params.id);
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range ?? ""));
  const range = m && (m[1] || m[2]) ? { start: m[1] ? Number(m[1]) : 0, end: m[2] ? Number(m[2]) : undefined } : undefined;
  const rec = await openRecording(s, range);
  if (!rec) throw notFound("Recording");
  res.status(range ? 206 : 200);
  res.setHeader("Content-Type", rec.mime);
  res.setHeader("Accept-Ranges", "bytes");
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("Content-Length", String(rec.end - rec.start + 1));
  if (range) res.setHeader("Content-Range", `bytes ${rec.start}-${rec.end}/${rec.bytes}`);
  rec.stream.on("error", () => res.destroy());
  res.on("close", () => rec.stream.destroy()); // a media element aborts range requests often: never leave the cursor open
  rec.stream.pipe(res);
});

/** Student-initiated deletion of the stored conversation. Scores stay; quotes and answer summaries derived from it go. */
aiMockRouter.delete("/sessions/:id/interview/transcript", async (req, res) => {
  const s = await load(req, req.params.id);
  if (s.state === "INTERVIEW_IN_PROGRESS") throw new AppError(409, "in_progress", "End the interview before deleting its transcript.");
  const removed = (await AiMockMessage.deleteMany({ sessionId: s._id })).deletedCount;
  // The audio is the same conversation: deleting the transcript deletes it too.
  await deleteRecording(s._id);
  await AiMockSession.updateOne({ _id: s._id }, { $unset: { "rounds.interview.recording": "" } });
  const ev = await AiMockEvaluation.findOne({ sessionId: s._id, kind: "interview" });
  if (ev?.data) {
    const d = ev.data as { categories?: Array<{ evidence: unknown[] }>; questions?: Array<{ answerSummary: string; improvedAnswer?: string }> };
    for (const c of d.categories ?? []) c.evidence = [];
    for (const q of d.questions ?? []) q.answerSummary = "(removed with the transcript)";
    ev.markModified("data");
    await ev.save();
  }
  const rep = await AiMockReport.findOne({ sessionId: s._id });
  if (rep?.data) {
    const iv = (rep.data as { interview?: { evaluation?: { categories?: Array<{ evidence: unknown[] }>; questions?: Array<{ answerSummary: string }> }; transcriptStored?: boolean } }).interview;
    for (const c of iv?.evaluation?.categories ?? []) c.evidence = [];
    for (const q of iv?.evaluation?.questions ?? []) q.answerSummary = "(removed with the transcript)";
    if (iv) iv.transcriptStored = false;
    rep.markModified("data");
    await rep.save();
  }
  await append(req.user!.id, "aimock.transcript_deleted", { sessionId: String(s._id), messages: removed });
  res.json({ ok: true, removed });
});

// ---------------------------------------------------------------- report

aiMockRouter.get("/sessions/:id/report", async (req, res) => {
  const s = await load(req, req.params.id);
  if (s.state !== "COMPLETED") return res.status(409).json({ error: { code: "not_ready", message: s.state === "EVALUATING" || s.state === "INTERVIEW_COMPLETED" ? "Your report is still being prepared." : `The report is not available while the interview is ${s.state}.`, details: { state: s.state } } });
  const r = await AiMockReport.findOne({ sessionId: s._id }).lean();
  if (!r) throw notFound("Report");
  res.json({ session: sessionView(s), report: { ...(r.data as object), recording: recordingInfo(s) } });
});

export { LIMITS };
