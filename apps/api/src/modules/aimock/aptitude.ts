import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  AIMOCK_LENGTHS,
  generatedQuestionSchema,
  optionNumber,
  sameQuestion,
  scoreAptitude,
  topicsBy,
  validateAptitudeQuestion,
  type AiMockDifficulty,
  type AptitudeScore,
  type GeneratedQuestion,
} from "@praman/shared";
import { AiMockQuestion, AiMockResponse, AiMockSession } from "../../db/models";
import { AppError } from "../../util/errors";
import { llmJson, sanitiseUntrusted } from "./llm";
import { chargeLlm, errMessage, transition, type SessionDoc } from "./session";

const PLAN: Array<{ category: string; share: number; guidance: string }> = [
  { category: "Quantitative aptitude", share: 0.24, guidance: "percentages, ratios, time-speed-distance, time and work, profit and loss, simple and compound interest, averages, number systems, permutations and combinations. Every numeric question MUST include a calc field." },
  { category: "Logical reasoning", share: 0.2, guidance: "series and patterns, syllogisms, blood relations, coding-decoding, direction sense, seating arrangements with few entities." },
  { category: "Verbal ability", share: 0.16, guidance: "reading comprehension with a SHORT passage included in the statement, sentence correction, synonyms/antonyms with context, para-jumbles written out, fill in the blanks." },
  { category: "Data interpretation", share: 0.14, guidance: "a small table or list of numbers written as plain text inside the statement, then a calculation question about it. Include a calc field." },
  { category: "Analytical reasoning", share: 0.14, guidance: "conditional statements, assumptions and conclusions, puzzles with clear constraints that have exactly one valid answer." },
  { category: "Problem-solving", share: 0.12, guidance: "word problems, estimation, algorithmic thinking puzzles (no code), optimisation with small numbers. Include a calc field when the answer is numeric." },
];

const DIFFICULTY_MIX: Record<AiMockDifficulty, string> = {
  beginner: "70% beginner, 30% intermediate",
  intermediate: "20% beginner, 60% intermediate, 20% advanced",
  advanced: "10% intermediate, 90% advanced (campus-placement hard level, multi-step reasoning)",
};

function batchPrompt(category: string, guidance: string, count: number, difficulty: AiMockDifficulty, role: string, avoid: string[]) {
  return {
    system:
      "You write fair, unambiguous multiple-choice aptitude questions for campus placement tests. " +
      "Each question has exactly four options and exactly ONE correct option. You verify every calculation before answering. Reply with JSON only.",
    user:
      `Write ${count} NEW questions in the category "${category}". Topics to draw from: ${guidance}\n` +
      `Difficulty mix: ${DIFFICULTY_MIX[difficulty]}. The candidate is applying for: ${role} (do not make questions about the role itself; this is an aptitude test).\n` +
      `Rules:\n- Four distinct options; no "all of the above", "none of the above" or "both A and B".\n- Exactly one correct option; correctIndex is its 0-based position.\n` +
      `- explanation: a clear step-by-step reason the correct option is right (at least 20 characters).\n` +
      `- expectedSeconds: realistic time to solve (30-180).\n- marks: 1 for beginner/intermediate, 2 for advanced.\n` +
      `- For numeric answers add "calc": {"expression": "<pure arithmetic using + - * / ^ ( ) sqrt()>", "result": <number>} that evaluates to the correct numeric value, and make the correct option contain that number.\n` +
      `- Questions must be self-contained, culturally neutral and solvable without a calculator beyond simple arithmetic.\n` +
      (avoid.length ? `- Do NOT repeat or paraphrase these existing questions:\n${avoid.slice(0, 40).map((a) => `  * ${a.slice(0, 90)}`).join("\n")}\n` : "") +
      `Return JSON: {"questions":[{"statement":string,"options":[string,string,string,string],"correctIndex":0-3,"explanation":string,"topic":string,"category":"${category}","difficulty":"beginner|intermediate|advanced","marks":1-3,"expectedSeconds":number,"calc":{"expression":string,"result":number}?}]}`,
  };
}

const NL = String.fromCharCode(10);
const verifySchema = z.object({ answers: z.array(z.object({ n: z.number().int(), work: z.string().optional(), answerIndex: z.number().int().min(0).max(3).nullable() })).max(20) });

/** One blinded solve of up to a few questions: the solver sees statements and options only, never the key. */
export function solveBlind(batch: GeneratedQuestion[]) {
  return llmJson(
    "aptitude_verify",
    {
      system:
        "You are a careful examinee solving multiple-choice aptitude questions. Solve each one independently from scratch: write out your working (every step, and a check of each constraint or parity/feasibility condition) in the \"work\" field BEFORE choosing the answer. " +
        "Check all options, not just the first that fits. If the question is ambiguous, impossible, has no correct option, or has more than one, set answerIndex to null. Reply with JSON only.",
      user:
        batch.map((q, i) => [`Question ${i + 1}: ${q.statement}`, ...q.options.map((o, j) => `  ${j}) ${o}`)].join(NL)).join(NL + NL) +
        NL + NL + `Return JSON: {"answers":[{"n":1,"work":"step-by-step working, under 500 characters","answerIndex":0-3 or null}, ...]} with one entry per question, in order.`,
      maxTokens: 6000,
      temperature: 0.1,
    },
    verifySchema,
  );
}

/** Blinded independent solve. Returns the questions whose key matches the independent answer; the rest are rejected. */
export async function verifyAnswers(session: SessionDoc, qs: GeneratedQuestion[]): Promise<{ ok: GeneratedQuestion[]; bad: RejectedQuestion[]; calls: number }> {
  const ok: GeneratedQuestion[] = [];
  const bad: RejectedQuestion[] = [];
  const batches: GeneratedQuestion[][] = [];
  for (let i = 0; i < qs.length; i += 7) batches.push(qs.slice(i, i + 7));
  if (!batches.length) return { ok, bad, calls: 0 };
  await chargeLlm(session._id, batches.length);
  const results = await Promise.allSettled(batches.map((batch) => solveBlind(batch)));
  results.forEach((res, bi) => {
    batches[bi].forEach((q, i) => {
      if (res.status === "rejected") return void bad.push({ statement: q.statement.slice(0, 120), issues: ["could not be independently verified"] });
      const got = res.value.data.answers.find((a) => a.n === i + 1)?.answerIndex;
      if (got === q.correctIndex) ok.push(q);
      else bad.push({ statement: q.statement.slice(0, 120), issues: [got === null || got === undefined ? "independent solver found it ambiguous or unanswerable" : `independent solver chose option ${got}, the key says ${q.correctIndex}`] });
    });
  });
  return { ok, bad, calls: batches.length };
}

export interface RejectedQuestion { statement: string; issues: string[] }

/** Builds the deck: generate in parallel batches, validate every question, drop duplicates, top up, never show an unchecked one. */
export async function generateAptitude(
  session: SessionDoc,
): Promise<{ questions: Array<GeneratedQuestion & { checked: boolean }>; rejected: RejectedQuestion[]; model: string; calls: number }> {
  const cfg = session.config;
  const target = AIMOCK_LENGTHS[cfg.length as keyof typeof AIMOCK_LENGTHS].aptitudeQuestions;
  const accepted: Array<GeneratedQuestion & { checked: boolean }> = [];
  const rejected: RejectedQuestion[] = [];
  let model = "";
  let calls = 0;

  const want = PLAN.map((p) => ({ ...p, n: Math.max(2, Math.round(p.share * target)) }));
  let have = new Map<string, number>();
  for (let round = 0; round < 3 && accepted.length < target; round++) {
    const jobs = want
      .map((p) => ({ p, need: round === 0 ? p.n : Math.max(0, p.n - (have.get(p.category) ?? 0)) }))
      .filter((j) => j.need > 0);
    if (round > 0 && !jobs.length) {
      // Categories are full but the total is short because of rounding: top up from the largest category.
      jobs.push({ p: want[0], need: target - accepted.length });
    }
    await chargeLlm(session._id, jobs.length);
    calls += jobs.length;
    const avoid = accepted.map((a) => a.statement);
    const results = await Promise.allSettled(
      jobs.map(async ({ p, need }) => {
        const r = await llmJson("aptitude", { ...batchPrompt(p.category, p.guidance, Math.ceil(need * (round === 0 ? 1.25 : 1.6)), cfg.difficulty as AiMockDifficulty, cfg.role, avoid), maxTokens: 6000, temperature: 0.7 }, generatedBatch);
        model = r.model;
        return { p, items: r.data.questions };
      }),
    );
    const cands: GeneratedQuestion[] = [];
    for (const res of results) {
      if (res.status === "rejected") continue;
      for (const raw of res.value.items) {
        const parsed = generatedQuestionSchema.safeParse({ ...(raw as object), category: res.value.p.category });
        if (!parsed.success) {
          rejected.push({ statement: String((raw as { statement?: string })?.statement ?? "").slice(0, 120), issues: parsed.error.issues.slice(0, 2).map((i) => `${i.path.join(".")}: ${i.message}`) });
          continue;
        }
        const q = parsed.data;
        const issues = validateAptitudeQuestion(q);
        if (accepted.some((a) => sameQuestion(a.statement, q.statement)) || cands.some((c) => sameQuestion(c.statement, q.statement))) issues.push("duplicate of another question");
        if (issues.length) {
          rejected.push({ statement: q.statement.slice(0, 120), issues });
          continue;
        }
        cands.push(q);
      }
    }
    // An independent, blinded solve: the model that writes a question also writes its answer key, and keys are sometimes
    // wrong even when the explanation sounds convincing. A second pass that never sees the key must reach the same answer.
    const checked = await verifyAnswers(session, cands);
    calls += checked.calls;
    rejected.push(...checked.bad);
    {
      for (const q of checked.ok) {
        const inCat = accepted.filter((a) => a.category === q.category).length;
        const cap = want.find((w) => w.category === q.category)!.n + (round > 0 ? 3 : 0);
        if (accepted.length >= target || inCat >= cap) continue;
        accepted.push({ ...q, checked: true });
      }
    }
    have = new Map<string, number>();
    for (const a of accepted) have.set(a.category, (have.get(a.category) ?? 0) + 1);
  }
  // Enough good questions or nothing: a short deck is acceptable, a broken one is not.
  if (accepted.length < Math.max(10, Math.ceil(target * 0.8))) {
    throw new AppError(502, "aptitude_generation_failed", `Only ${accepted.length} of ${target} questions passed validation. Please try again.`);
  }
  return { questions: accepted, rejected, model, calls };
}

const generatedBatch = z.object({ questions: z.array(z.unknown()).min(1).max(40) });

const shuffle = <T>(a: T[]): T[] => {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
};

/** Numeric options are sorted ascending; others are shuffled so the answer is not predictably in one position. */
function arrangeOptions(q: GeneratedQuestion): { options: string[]; correctIndex: number } {
  const correct = q.options[q.correctIndex];
  const nums = q.options.map(optionNumber);
  const options = nums.every((n) => n !== null) ? [...q.options].sort((a, b) => (optionNumber(a) as number) - (optionNumber(b) as number)) : shuffle(q.options);
  return { options, correctIndex: options.indexOf(correct) };
}

export async function persistAptitude(session: SessionDoc, deck: Awaited<ReturnType<typeof generateAptitude>>): Promise<void> {
  const rows = shuffle(deck.questions).map((q, i) => {
    const a = arrangeOptions(q);
    return {
      sessionId: session._id,
      userId: session.userId,
      qid: `q-${randomUUID().slice(0, 8)}`,
      order: i + 1,
      statement: q.statement,
      options: a.options,
      correctIndex: a.correctIndex,
      explanation: q.explanation,
      topic: q.topic,
      category: q.category,
      difficulty: q.difficulty,
      marks: q.marks,
      expectedSeconds: q.expectedSeconds,
      checked: q.checked,
    };
  });
  await AiMockQuestion.deleteMany({ sessionId: session._id }); // a retried generation starts from an empty deck
  await AiMockQuestion.insertMany(rows);
  const durationSec = AIMOCK_LENGTHS[session.config.length as keyof typeof AIMOCK_LENGTHS].aptitudeMinutes * 60;
  const now = new Date();
  await transition(session, "GENERATING_APTITUDE", "APTITUDE_IN_PROGRESS", {
    "rounds.aptitude.startedAt": now,
    "rounds.aptitude.deadlineAt": new Date(now.getTime() + durationSec * 1000),
    "rounds.aptitude.durationSec": durationSec,
    "rounds.aptitude.questionCount": rows.length,
    "rounds.aptitude.generation": { model: deck.model, calls: deck.calls, rejected: deck.rejected.length, rejectedSample: deck.rejected.slice(0, 5), validated: rows.length, deterministicChecks: rows.filter((r) => r.checked).length },
  });
}

/** What the browser may see: never the answer key or the explanations. */
export async function aptitudeView(session: SessionDoc) {
  const [qs, rs] = await Promise.all([AiMockQuestion.find({ sessionId: session._id }).sort({ order: 1 }).lean(), AiMockResponse.find({ sessionId: session._id }).lean()]);
  return {
    questions: qs.map((q) => ({ qid: q.qid, order: q.order, statement: q.statement, options: q.options, topic: q.topic, category: q.category, difficulty: q.difficulty, marks: q.marks, expectedSeconds: q.expectedSeconds })),
    responses: Object.fromEntries(rs.map((r) => [r.qid, { selected: r.selected ?? null, marked: r.marked, timeSpentSec: r.timeSpentSec }])),
    deadlineAt: session.rounds?.aptitude?.deadlineAt ?? null,
    durationSec: session.rounds?.aptitude?.durationSec ?? null,
    serverNow: new Date().toISOString(),
  };
}

export async function saveAnswer(session: SessionDoc, qid: string, body: { selected?: number | null; marked?: boolean; timeSpentSec?: number }): Promise<void> {
  if (session.state !== "APTITUDE_IN_PROGRESS") throw new AppError(409, "invalid_state", "This assessment is not accepting answers.");
  const deadline = session.rounds?.aptitude?.deadlineAt;
  if (deadline && Date.now() > new Date(deadline).getTime() + 5000) throw new AppError(409, "time_up", "Time is up. Your answers are being submitted.");
  if (!(await AiMockQuestion.exists({ sessionId: session._id, qid }))) throw new AppError(404, "not_found", "Question not found");
  const set: Record<string, unknown> = { userId: session.userId };
  if (body.selected !== undefined) set.selected = body.selected;
  if (body.marked !== undefined) set.marked = body.marked;
  if (body.timeSpentSec !== undefined) set.timeSpentSec = Math.max(0, Math.min(3600, Math.round(body.timeSpentSec)));
  await AiMockResponse.updateOne({ sessionId: session._id, qid }, { $set: set }, { upsert: true });
  await AiMockSession.updateOne({ _id: session._id }, { $set: { lastActiveAt: new Date() } });
}

export async function computeAptitude(session: SessionDoc): Promise<AptitudeScore> {
  const [qs, rs] = await Promise.all([AiMockQuestion.find({ sessionId: session._id }).sort({ order: 1 }).lean(), AiMockResponse.find({ sessionId: session._id }).lean()]);
  const responses = Object.fromEntries(rs.map((r) => [r.qid, { selected: r.selected ?? null, timeSpentSec: r.timeSpentSec }]));
  const usedSec = rs.reduce((a, r) => a + (r.timeSpentSec ?? 0), 0);
  const cap = session.rounds?.aptitude?.durationSec ?? usedSec;
  return scoreAptitude(
    qs.map((q) => ({ qid: q.qid, topic: q.topic ?? "General", category: q.category ?? "General", marks: q.marks ?? 1, correctIndex: q.correctIndex, expectedSeconds: q.expectedSeconds ?? 60 })),
    responses,
    Math.min(usedSec, cap),
  );
}

/** Idempotent: the first caller scores and moves the state, every later caller gets the stored result. */
export async function submitAptitude(session: SessionDoc, reason: "student" | "timer"): Promise<{ result: AptitudeScore & { submittedBy?: string }; first: boolean }> {
  if (session.state !== "APTITUDE_IN_PROGRESS") {
    const stored = session.rounds?.aptitude?.result as AptitudeScore | undefined;
    if (stored) return { result: stored, first: false };
    throw new AppError(409, "invalid_state", "The aptitude assessment is not in progress.");
  }
  const result = { ...(await computeAptitude(session)), submittedBy: reason };
  try {
    await transition(session, "APTITUDE_IN_PROGRESS", "APTITUDE_COMPLETED", { "rounds.aptitude.submittedAt": new Date(), "rounds.aptitude.result": result });
    return { result, first: true };
  } catch (e) {
    if (e instanceof AppError && e.code === "invalid_state") {
      const fresh = await AiMockSession.findById(session._id).lean();
      const stored = fresh?.rounds?.aptitude?.result as AptitudeScore | undefined;
      if (stored) return { result: stored, first: false };
    }
    throw e;
  }
}

/** After submission the student may see answers and explanations. */
export async function aptitudeReview(session: SessionDoc) {
  const [qs, rs] = await Promise.all([AiMockQuestion.find({ sessionId: session._id }).sort({ order: 1 }).lean(), AiMockResponse.find({ sessionId: session._id }).lean()]);
  const byQ = new Map(rs.map((r) => [r.qid, r]));
  return qs.map((q) => {
    const r = byQ.get(q.qid);
    const selected = r?.selected ?? null;
    return { qid: q.qid, order: q.order, statement: q.statement, options: q.options, topic: q.topic, category: q.category, difficulty: q.difficulty, marks: q.marks, correctIndex: q.correctIndex, explanation: q.explanation, selected, status: selected === null ? "unattempted" : selected === q.correctIndex ? "correct" : "incorrect", timeSpentSec: r?.timeSpentSec ?? 0 };
  });
}

const analysisSchema = z.object({
  // Counts and lengths are trimmed rather than rejected: a coach that lists seven topics should not lose the whole analysis.
  summary: z.string().transform((t) => t.slice(0, 900)),
  reasoning: z.string().transform((t) => t.slice(0, 700)),
  timeManagement: z.string().transform((t) => t.slice(0, 600)),
  strongTopics: z.array(z.string()).transform((a) => a.slice(0, 6).map((t) => t.slice(0, 80))),
  weakTopics: z.array(z.string()).transform((a) => a.slice(0, 6).map((t) => t.slice(0, 80))),
  practiceAreas: z.array(z.string()).transform((a) => a.slice(0, 6).map((t) => t.slice(0, 200))),
});
export type AptitudeAnalysis = z.infer<typeof analysisSchema>;

/** Background AI analysis of the deterministic result. It explains the numbers; it never changes them. */
export async function analyseAptitude(session: SessionDoc): Promise<void> {
  const result = session.rounds?.aptitude?.result as AptitudeScore | undefined;
  if (!result) return;
  try {
    await chargeLlm(session._id);
    const review = await aptitudeReview(session);
    const wrong = review.filter((r) => r.status === "incorrect").slice(0, 8).map((r) => `- [${r.topic}] ${sanitiseUntrusted(r.statement, 140)}`);
    const out = await llmJson(
      "analysis",
      {
        system: "You are an aptitude coach. You are given measured results. Explain them; never contradict the numbers. Reply with JSON only.",
        user:
          `Results (measured by Praman, authoritative): ${JSON.stringify({ percent: result.percent, correct: result.correct, incorrect: result.incorrect, unattempted: result.unattempted, accuracy: result.accuracy, byTopic: result.byTopic, byCategory: result.byCategory, timing: result.timing })}\n` +
          `Deterministic strong topics: ${topicsBy(result.byTopic, "strong").join(", ") || "none"}; weak topics: ${topicsBy(result.byTopic, "weak").join(", ") || "none"}.\n` +
          `Some questions answered incorrectly:\n${wrong.join("\n") || "(none)"}\n` +
          `Write: summary (2-3 sentences), reasoning (what the mistakes suggest about reasoning habits), timeManagement (use timing.ratio: used time / expected time), strongTopics, weakTopics (use the topic names above), practiceAreas (specific things to practise).\n` +
          `Return JSON: {"summary":string,"reasoning":string,"timeManagement":string,"strongTopics":[string],"weakTopics":[string],"practiceAreas":[string]}`,
        maxTokens: 1500,
      },
      analysisSchema,
    );
    await AiMockSession.updateOne({ _id: session._id }, { $set: { "rounds.aptitude.analysis": { status: "ready", data: out.data, model: out.model } } });
  } catch (e) {
    await AiMockSession.updateOne({ _id: session._id }, { $set: { "rounds.aptitude.analysis": { status: "failed", error: errMessage(e) } } });
  }
}
