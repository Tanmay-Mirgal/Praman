import {
  DEFAULT_SCORING,
  interviewEvaluationSchema,
  interviewSkillSignals,
  scoreInterview,
  type InterviewEvaluation,
  type InterviewWeights,
  type ScoringConfig,
} from "@praman/shared";
import { AiMockEvaluation, AiMockMessage, AiMockSession, Profile } from "../../db/models";
import { append } from "../audit/audit";
import { contextBlock, type InterviewContext } from "./context";
import { settleCoding } from "./coding";
import { llmJson, sanitiseUntrusted, UNTRUSTED_RULE } from "./llm";
import { INTERVIEW_EVAL_JSON_SCHEMA } from "./schemas";
import { addImprovementPlan, buildReport, integrateRoadmap, saveReport } from "./report";
import { chargeLlm, errMessage, jobRunning, runJob, transition, waitForJobs, type SessionDoc } from "./session";

/**
 * Interview Evaluation Service. A SEPARATE model call from the conversational interviewer, working only from the
 * stored transcript. Every significant claim must carry a verbatim quote from the student's answers; quotes that are
 * not really in the transcript are discarded, and a category without verifiable evidence is reported as
 * "insufficient evidence" instead of being scored.
 */

const normQ = (s: string) => s.toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();

export interface StoredInterviewEvaluation extends InterviewEvaluation {
  insufficient?: boolean;
  reason?: string;
  droppedEvidence?: number;
}

export const MIN_STUDENT_TURNS = 3;
export const MIN_STUDENT_CHARS = 250;

export function verifyEvaluation(ev: InterviewEvaluation, studentText: string): { evaluation: InterviewEvaluation; dropped: number } {
  const hay = normQ(studentText);
  let dropped = 0;
  const categories = ev.categories.map((c) => {
    const evidence = c.evidence.filter((e) => {
      const q = normQ(e.quote);
      const ok = q.length >= 6 && hay.includes(q);
      if (!ok) dropped++;
      return ok;
    });
    // A score needs at least one real quote behind it.
    if (c.score !== null && !c.insufficientEvidence && evidence.length === 0) {
      return { ...c, evidence, score: null, insufficientEvidence: true, summary: c.summary || "Not enough verifiable evidence in the transcript." };
    }
    return { ...c, evidence };
  });
  return { evaluation: { ...ev, categories }, dropped };
}

export async function evaluateInterview(session: SessionDoc): Promise<void> {
  const existing = await AiMockEvaluation.findOne({ sessionId: session._id, kind: "interview" }).lean();
  if (existing) return;
  const msgs = await AiMockMessage.find({ sessionId: session._id }).sort({ seq: 1 }).lean();
  const student = msgs.filter((m) => m.role === "student");
  const studentText = student.map((m) => m.text).join("\n");
  const weights = ((session.scoring as ScoringConfig | undefined)?.interview ?? DEFAULT_SCORING.interview) as InterviewWeights;

  if (student.length < MIN_STUDENT_TURNS || studentText.length < MIN_STUDENT_CHARS) {
    await AiMockEvaluation.create({
      sessionId: session._id,
      userId: session.userId,
      kind: "interview",
      data: { insufficient: true, reason: `The interview ended with ${student.length} answer(s) and ${studentText.length} characters of student speech, which is not enough to evaluate fairly. No interview score was given.`, categories: [], questions: [], strongAnswers: [], weakAnswers: [], missedConcepts: [], technicalFeedback: "", communicationFeedback: "", recommendations: [], transcriptReliability: "poor" },
      score: { percent: null, groups: {}, usedWeights: 0 },
    });
    return;
  }

  const ctx = session.context as InterviewContext;
  const transcript = msgs.map((m) => (m.role === "interviewer" ? `INTERVIEWER: ${m.text}` : `STUDENT: <<<DATA\n${sanitiseUntrusted(m.text, 2500)}\nDATA>>>`)).join("\n");
  await chargeLlm(session._id);
  const out = await llmJson(
    "interview_eval",
    {
      system:
        "You are an independent interview assessor reviewing a transcript of a spoken mock interview. You are NOT the interviewer. Judge only what the student actually said. " +
        "Never penalise accent, speech style, disability, appearance, background noise or likely speech-recognition errors (the transcript is machine-transcribed). Do not infer personality or emotion. " +
        "Every score must be backed by 1-3 evidence items whose \"quote\" is copied VERBATIM from a STUDENT line. If a category lacks evidence in the transcript, set score null and insufficientEvidence true. " +
        UNTRUSTED_RULE +
        " Reply with JSON only.",
      user:
        `Role: ${session.config.role}, difficulty ${session.config.difficulty}.\nStudent profile (for judging project understanding; do not reward claims the student did not make in the interview):\n${contextBlock(ctx, { resume: false })}\n\nTRANSCRIPT:\n${transcript.slice(0, 24000)}\n\n` +
        `Score each category 0-10 (10 = outstanding for a fresher at this level): technicalKnowledge, conceptualUnderstanding, projectUnderstanding, problemSolving, answerRelevance, reasoningQuality, communicationClarity, practicalEngineering, behavioural. Include all nine categories.\n` +
        `Also: questions (one entry per interviewer question: question, answerSummary, score 0-10 or null, verdict strong|adequate|weak|unanswered, feedback, good = what the student did well (one sentence), missing = what was missing or wrong (one sentence), improvedAnswer = how a strong candidate would have answered, in 2-4 sentences), strongAnswers, weakAnswers, missedConcepts (technical concepts the student missed or got wrong), technicalFeedback, communicationFeedback (clarity and structure only), recommendations, and transcriptReliability good|partial|poor.\n` +
        `Return JSON: {"categories":[{"category":string,"score":number|null,"insufficientEvidence":boolean,"summary":string,"evidence":[{"quote":string,"note":string}]}],"questions":[{"question","answerSummary","score","verdict","feedback","good","missing","improvedAnswer"}],"strongAnswers":[string],"weakAnswers":[string],"missedConcepts":[string],"technicalFeedback":string,"communicationFeedback":string,"recommendations":[string],"transcriptReliability":string}`,
      maxTokens: 6000,
      temperature: 0.2,
      timeoutMs: 120_000,
      jsonSchema: INTERVIEW_EVAL_JSON_SCHEMA,
    },
    interviewEvaluationSchema,
  );
  const { evaluation, dropped } = verifyEvaluation(out.data, studentText);
  const score = scoreInterview(evaluation, weights);
  // Deterministic, from quotes already checked against the transcript. The model never says which skills are proven.
  const profile = await Profile.findOne({ userId: session.userId }).select("skills").lean();
  const signals = interviewSkillSignals(evaluation.categories, (profile?.skills ?? []).map((x) => x.name)).map(({ skill, quotes }) => ({ skill, quotes }));
  await AiMockEvaluation.create({ sessionId: session._id, userId: session.userId, kind: "interview", data: { ...evaluation, droppedEvidence: dropped }, score, signals, model: out.model, promptHash: out.promptHash });
}

/** Moves a finished interview into EVALUATING and runs the evaluation as a background job. Safe to call twice. */
export async function startEvaluation(sessionId: unknown, tenantId: string): Promise<void> {
  const fresh = await AiMockSession.findById(sessionId);
  if (!fresh) return;
  if (fresh.state === "INTERVIEW_COMPLETED") await transition(fresh, "INTERVIEW_COMPLETED", "EVALUATING", { "rounds.interview.evaluation": { status: "running" }, error: null });
  else if (fresh.state === "FAILED" && fresh.failedFrom === "EVALUATING") await transition(fresh, "FAILED", "EVALUATING", { "rounds.interview.evaluation": { status: "running" }, error: null });
  else if (fresh.state !== "EVALUATING") return;
  ensureEvaluationJob(String(sessionId), tenantId);
}

export function ensureEvaluationJob(sessionId: string, tenantId: string): void {
  runJob(
    `eval:${sessionId}`,
    tenantId,
    async () => {
      const s = await AiMockSession.findById(sessionId);
      if (!s || s.state !== "EVALUATING") return;
      await evaluateInterview(s);
      // Let any code evaluations that are still running finish (bounded), then settle the coding round.
      const deadline = Date.now() + 90_000;
      let coding = await settleCoding(s);
      while (!coding && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 1500));
        coding = await settleCoding(s);
      }
      if (jobRunning(`apt:${sessionId}`)) await waitForJobs(15_000);
      const fresh = (await AiMockSession.findById(sessionId))!;
      const report = await buildReport(fresh);
      await addImprovementPlan(fresh, report);
      await saveReport(fresh, report);
      const roadmap = await integrateRoadmap(fresh, report);
      await transition(fresh, "EVALUATING", "COMPLETED", { completedAt: new Date(), "rounds.interview.evaluation": { status: "ready", roadmap }, "rounds.coding.result": coding });
      await append(String(fresh.userId), "aimock.completed", { sessionId, overall: report.summary.overall });
    },
    async (e) => {
      const s = await AiMockSession.findById(sessionId);
      if (s?.state === "EVALUATING") await transition(s, "EVALUATING", "FAILED", { failedFrom: "EVALUATING", error: errMessage(e), "rounds.interview.evaluation": { status: "failed", error: errMessage(e) } });
    },
  );
}
