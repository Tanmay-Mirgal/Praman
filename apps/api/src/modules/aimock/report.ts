import { z } from "zod";
import {
  computeOverall,
  curatedResources,
  DEFAULT_SCORING,
  interviewRubric,
  INTERVIEW_CATEGORY_LABEL,
  nextPractice,
  searchResource,
  topicsBy,
  type AptitudeScore,
  type InterviewEvaluation,
  type InterviewScore,
  type Resource,
  type ScoringConfig,
} from "@praman/shared";
import { AiMockEvaluation, AiMockMessage, AiMockReport, Roadmap } from "../../db/models";
import { llmJson, llmConfigured } from "./llm";
import { chargeLlm, errMessage, type SessionDoc } from "./session";
import { settleCoding, type CodingRoundResult } from "./coding";

/**
 * Performance Report Service and Learning Roadmap Integration Service.
 * Scores come from measured evidence only (answer key, executed tests, verified transcript evidence). The AI writes
 * the improvement plan; it never sets a score.
 */

export interface Competency { name: string; percent: number; source: "aptitude" | "coding" | "interview"; detail?: string }

const planSchema = z.object({
  topicsToRevise: z.array(z.string()).transform((a) => a.slice(0, 8).map((t) => t.slice(0, 160))),
  codingProblemsToPractise: z.array(z.string()).transform((a) => a.slice(0, 6).map((t) => t.slice(0, 200))),
  conceptsToLearn: z.array(z.string()).transform((a) => a.slice(0, 8).map((t) => t.slice(0, 160))),
  projectImprovements: z.array(z.string()).transform((a) => a.slice(0, 5).map((t) => t.slice(0, 240))),
  communicationExercises: z.array(z.string()).transform((a) => a.slice(0, 5).map((t) => t.slice(0, 240))),
  resourceTopics: z.array(z.string()).transform((a) => a.slice(0, 5).map((t) => t.slice(0, 60))),
  summary: z.string().transform((t) => t.slice(0, 600)),
});

function nextDifficulty(overall: number | null, current: string): "beginner" | "intermediate" | "advanced" {
  if (overall === null) return current as "beginner" | "intermediate" | "advanced";
  if (overall >= 75) return current === "advanced" ? "advanced" : current === "beginner" ? "intermediate" : "advanced";
  if (overall < 45) return current === "advanced" ? "intermediate" : "beginner";
  return current as "beginner" | "intermediate" | "advanced";
}

function resourcesFor(topics: string[]): Resource[] {
  const out: Resource[] = [];
  for (const t of topics) {
    const cur = curatedResources(t);
    if (cur.length) out.push(...cur.slice(0, 2));
    else out.push(searchResource("article", `${t}: tutorial and practice`, "Web search"));
  }
  const seen = new Set<string>();
  return out.filter((r) => (seen.has(r.url) ? false : (seen.add(r.url), true))).slice(0, 8);
}

export async function buildReport(session: SessionDoc) {
  const scoring = (session.scoring ?? DEFAULT_SCORING) as ScoringConfig;
  const apt = session.rounds?.aptitude?.result as AptitudeScore | undefined;
  const aptAnalysis = session.rounds?.aptitude?.analysis as { status: string; data?: Record<string, unknown> } | undefined;
  const coding: CodingRoundResult | null = await settleCoding(session);
  const evalDoc = await AiMockEvaluation.findOne({ sessionId: session._id, kind: "interview" }).lean();
  const interviewEval = evalDoc?.data as (InterviewEvaluation & { insufficient?: boolean; reason?: string }) | undefined;
  const interviewScore = evalDoc?.score as InterviewScore | undefined;
  const messages = await AiMockMessage.find({ sessionId: session._id }).sort({ seq: 1 }).lean();

  const rounds = {
    aptitude: apt ? apt.percent : null,
    coding: coding && coding.challenges ? coding.percent : null,
    interview: interviewScore?.percent ?? null,
  };
  const overall = computeOverall(rounds, scoring.overall, scoring.cutoffs);

  const competencies: Competency[] = [];
  if (apt) for (const [cat, s] of Object.entries(apt.byCategory)) if (s.marksTotal) competencies.push({ name: cat, percent: Math.round((s.marks / s.marksTotal) * 100), source: "aptitude", detail: `${s.correct}/${s.total} correct` });
  if (coding) for (const it of coding.items) competencies.push({ name: it.topic || it.title, percent: Math.round((it.score as { total: number }).total), source: "coding", detail: it.submitted ? `${it.passed}/${it.total} tests passed` : "not submitted" });
  if (interviewEval && !interviewEval.insufficient)
    for (const c of interviewEval.categories) if (c.score !== null && !c.insufficientEvidence) competencies.push({ name: INTERVIEW_CATEGORY_LABEL[c.category], percent: Math.round(c.score * 10), source: "interview" });
  const sorted = [...competencies].sort((a, b) => b.percent - a.percent);
  const strongest = sorted.filter((c) => c.percent >= 65).slice(0, 5).map((c) => c.name);
  const weakest = [...sorted].reverse().filter((c) => c.percent < 55).slice(0, 5).map((c) => c.name);

  const latency = session.rounds?.interview?.latency as { turns?: Array<{ clientMs?: number; serverMs?: number }> } | undefined;
  const pct = (xs: number[], p: number) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(p * xs.length))] : null);
  const clientMs = (latency?.turns ?? []).map((t) => t.clientMs).filter((x): x is number => typeof x === "number");
  const serverMs = (latency?.turns ?? []).map((t) => t.serverMs).filter((x): x is number => typeof x === "number");

  const interviewer = messages.filter((m) => m.role === "interviewer");
  const student = messages.filter((m) => m.role === "student");

  return {
    version: 1,
    config: session.config,
    summary: { overall: overall.overall, readiness: overall.readiness, rounds, strongest, weakest },
    scoring: { overallWeights: overall.weights, configuredWeights: scoring.overall, cutoffs: scoring.cutoffs, coding: scoring.coding, interview: scoring.interview },
    qualification: overall.qualification,
    competencies,
    // Presentation of measured numbers only: a group without evidence stays empty.
    rubric: interviewRubric(interviewScore?.groups, overall.readiness, { technical: interviewEval?.insufficient ? undefined : interviewEval?.technicalFeedback, communication: interviewEval?.insufficient ? undefined : interviewEval?.communicationFeedback }),
    nextPractice: nextPractice({
      missedConcepts: interviewEval?.missedConcepts ?? [],
      aptitudeWeakTopics: apt ? topicsBy(apt.byTopic, "weak") : [],
      codingWeakTags: (coding?.items ?? []).filter((i) => i.submitted && i.passed < i.total).flatMap((i) => (i.skillTags?.length ? i.skillTags : [i.topic || i.title])),
    }),
    aptitude: apt ? { ...apt, strongTopics: topicsBy(apt.byTopic, "strong"), weakTopics: topicsBy(apt.byTopic, "weak"), analysis: aptAnalysis?.status === "ready" ? aptAnalysis.data : null, analysisStatus: aptAnalysis?.status ?? "none" } : null,
    coding: coding ? { ...coding, skipped: Boolean(session.rounds?.coding?.skippedAt) } : { skipped: Boolean(session.rounds?.coding?.skippedAt), items: [] as NonNullable<typeof coding>["items"] },
    interview: {
      plannedSec: session.rounds?.interview?.plannedSec ?? null,
      durationSec: session.rounds?.interview?.elapsedSec ?? null,
      endReason: session.rounds?.interview?.endReason ?? null,
      questionsAsked: interviewer.length,
      answersGiven: student.length,
      transcriptStored: messages.length > 0,
      evaluation: interviewEval ?? null,
      score: interviewScore ?? null,
      provider: session.rounds?.interview?.provider ?? null,
      latency: { turns: clientMs.length || serverMs.length, clientMedianMs: pct(clientMs, 0.5), clientP95Ms: pct(clientMs, 0.95), serverMedianMs: pct(serverMs, 0.5), note: "Measured on this session: end of the student's speech to the first audible reply (client), and turn received to first audio sent (server)." },
    },
    improvement: null as null | Record<string, unknown>,
    notice: "AI-generated practice feedback. It is never used to decide placement eligibility.",
    generatedAt: new Date().toISOString(),
  };
}

export type FinalReport = Awaited<ReturnType<typeof buildReport>>;

/** AI-written improvement roadmap; falls back to a rules-based list built from the measured weak areas, and says so. */
export async function addImprovementPlan(session: SessionDoc, report: FinalReport): Promise<void> {
  const weak = report.summary.weakest;
  const aptWeak = report.aptitude?.weakTopics ?? [];
  const missed = report.interview.evaluation?.missedConcepts ?? [];
  const failedCoding = (report.coding?.items ?? []).filter((i) => i.passed < i.total).map((i) => i.topic || i.title);
  const next = nextDifficulty(report.summary.overall, session.config.difficulty);
  const topicsForResources = [...new Set([...missed, ...failedCoding, ...aptWeak])].slice(0, 5);
  let plan: Record<string, unknown>;
  try {
    if (!llmConfigured()) throw new Error("no model");
    await chargeLlm(session._id);
    const out = await llmJson(
      "analysis",
      {
        system: "You are a placement coach. Turn MEASURED results into a practical improvement plan. Do not invent scores. Reply with JSON only.",
        user:
          `Role: ${session.config.role}. Results: ${JSON.stringify({ overall: report.summary.overall, rounds: report.summary.rounds, weakest: weak, strongest: report.summary.strongest, aptitudeWeakTopics: aptWeak, interviewMissedConcepts: missed, codingTopicsNotFullyPassed: failedCoding, interviewTechnicalFeedback: report.interview.evaluation?.technicalFeedback ?? null })}\n` +
          `Write: topicsToRevise, codingProblemsToPractise (specific problem types, e.g. "sliding window on strings"), conceptsToLearn, projectImprovements (how to strengthen the student's own projects), communicationExercises (concrete drills), resourceTopics (up to 5 short technology/skill names suitable for looking up learning resources), summary (2 sentences).\n` +
          `Return JSON: {"topicsToRevise":[string],"codingProblemsToPractise":[string],"conceptsToLearn":[string],"projectImprovements":[string],"communicationExercises":[string],"resourceTopics":[string],"summary":string}`,
        maxTokens: 1500,
      },
      planSchema,
    );
    plan = { ...out.data, source: "ai", model: out.model };
  } catch (e) {
    plan = {
      source: "rules",
      reason: llmConfigured() ? `AI plan unavailable: ${errMessage(e)}` : "AI is not configured",
      topicsToRevise: [...new Set([...aptWeak, ...weak])].slice(0, 6),
      codingProblemsToPractise: failedCoding.map((t) => `More practice problems on: ${t}`).slice(0, 4),
      conceptsToLearn: missed.slice(0, 6),
      projectImprovements: [],
      communicationExercises: report.summary.rounds.interview !== null && (report.summary.rounds.interview as number) < 60 ? ["Record yourself explaining one project in 2 minutes: problem, your design choice, one trade-off, one thing you would change."] : [],
      resourceTopics: topicsForResources,
      summary: "Plan built from your weakest measured areas.",
    };
  }
  const topics = ((plan.resourceTopics as string[]) ?? topicsForResources).slice(0, 5);
  report.improvement = { ...plan, resources: resourcesFor(topics.length ? topics : topicsForResources), nextMockDifficulty: next, nextMockNote: next === session.config.difficulty ? `Try ${next} again after you have worked through the plan.` : `Suggested next difficulty: ${next}.` };
}

export async function saveReport(session: SessionDoc, report: FinalReport): Promise<void> {
  await AiMockReport.updateOne({ sessionId: session._id }, { $set: { userId: session.userId, data: report } }, { upsert: true });
}

/**
 * Adds the plan to the student's existing roadmap WITHOUT touching milestones or their progress. The weak topics also
 * reach the roadmap generator through buildRoadmapContext, so the next "update roadmap" accounts for them.
 */
export async function integrateRoadmap(session: SessionDoc, report: FinalReport): Promise<"added" | "no_roadmap"> {
  const rm = await Roadmap.findOne({ userId: session.userId });
  if (!rm) return "no_roadmap";
  const imp = report.improvement as { topicsToRevise?: string[]; codingProblemsToPractise?: string[]; conceptsToLearn?: string[]; communicationExercises?: string[]; projectImprovements?: string[]; nextMockDifficulty?: string } | null;
  const items: Array<{ kind: string; text: string }> = [
    ...(imp?.topicsToRevise ?? []).map((text) => ({ kind: "revise", text })),
    ...(imp?.codingProblemsToPractise ?? []).map((text) => ({ kind: "practise", text })),
    ...(imp?.conceptsToLearn ?? []).map((text) => ({ kind: "learn", text })),
    ...(imp?.projectImprovements ?? []).map((text) => ({ kind: "project", text })),
    ...(imp?.communicationExercises ?? []).map((text) => ({ kind: "communication", text })),
  ];
  const entry = { sessionId: session._id, at: new Date(), overall: report.summary.overall, weakTopics: report.summary.weakest, nextDifficulty: imp?.nextMockDifficulty, items };
  await Roadmap.updateOne({ _id: rm._id }, { $pull: { mockPractice: { sessionId: session._id } } });
  await Roadmap.updateOne({ _id: rm._id }, { $push: { mockPractice: { $each: [entry], $slice: -5 } } });
  return "added";
}
