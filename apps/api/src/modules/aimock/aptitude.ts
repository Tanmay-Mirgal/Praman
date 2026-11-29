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
import { APTITUDE_BATCH_JSON_SCHEMA } from "./schemas";
import { batchRetry, planAptitudeBatches, PLAN } from "./aptitudeBatches";
import { llmJson, retryWithBackoff, sanitiseUntrusted } from "./llm";
import { chargeLlm, errMessage, transition, type SessionDoc } from "./session";

const DIFFICULTY_MIX: Record<AiMockDifficulty, string> = {
  beginner: "70% beginner, 30% intermediate",
  intermediate: "20% beginner, 60% intermediate, 20% advanced",
  advanced: "10% intermediate, 90% advanced (campus-placement hard level, multi-step reasoning)",
};

function batchPrompt(batch: number, of: number, want: Array<{ category: string; ask: number; guidance: string }>, difficulty: AiMockDifficulty, role: string, avoid: string[]) {
  const total = want.reduce((a, w) => a + w.ask, 0);
  return {
    system:
      "You write fair, unambiguous multiple-choice aptitude questions for campus placement tests. " +
      "Each question has exactly four options and exactly ONE correct option. You verify every calculation before answering. Reply with JSON only.",
    user:
      `Batch ${batch} of ${of}. Write ${total} NEW questions, split across these categories:\n` +
      want.map((w) => `- ${w.ask} in the category "${w.category}". Topics to draw from: ${w.guidance}`).join("\n") +
      `\nDifficulty mix: ${DIFFICULTY_MIX[difficulty]}. The candidate is applying for: ${role} (do not make questions about the role itself; this is an aptitude test).\n` +
      `Rules:\n- Four distinct options; no "all of the above", "none of the above" or "both A and B".\n- Exactly one correct option; correctIndex is its 0-based position.\n` +
      `- explanation: a clear step-by-step reason the correct option is right (at least 20 characters).\n` +
      `- expectedSeconds: realistic time to solve (30-180).\n- marks: 1 for beginner/intermediate, 2 for advanced.\n` +
      `- For numeric answers add "calc": {"expression": "<pure arithmetic using + - * / ^ ( ) sqrt()>", "result": <number>} that evaluates to the correct numeric value, and make the correct option contain that number.\n` +
      `- Questions must be self-contained, culturally neutral and solvable without a calculator beyond simple arithmetic.\n` +
      (avoid.length ? `- Do NOT repeat or paraphrase these existing questions:\n${avoid.slice(-40).map((a) => `  * ${a.slice(0, 90)}`).join("\n")}\n` : "") +
      `Return JSON: {"questions":[{"statement":string,"options":[string,string,string,string],"correctIndex":0-3,"explanation":string,"topic":string,"category":string (one of the categories above),"difficulty":"beginner|intermediate|advanced","marks":1-3,"expectedSeconds":number,"calc":{"expression":string,"result":number}?}]}`,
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

export interface BatchResult {
  accepted: Array<GeneratedQuestion & { checked: boolean }>;
  rejected: RejectedQuestion[];
  model: string;
  calls: number;
}

/**
 * One batch: a single structured model call for a few categories, every question validated, duplicates dropped, then an
 * independent blinded solve. The whole sequence is retried with backoff; `min` makes a too-thin batch count as a failure.
 */
export async function generateAptitudeBatch(
  session: SessionDoc,
  plan: Array<{ category: string; n: number }>,
  avoid: string[],
  opts: { batch: number; of: number; min?: number },
): Promise<BatchResult> {
  const cfg = session.config;
  const want = plan.map((p, i) => ({ ...p, ask: p.n + (i === 0 ? (opts.min ? 2 : 1) : 0), guidance: PLAN.find((x) => x.category === p.category)?.guidance ?? "" }));
  const slots = plan.reduce((a, p) => a + p.n, 0);
  const rejected: RejectedQuestion[] = [];
  let model = "";
  let calls = 0;
  const accepted = await retryWithBackoff(async () => {
    await chargeLlm(session._id);
    calls++;
    const r = await llmJson("aptitude", { ...batchPrompt(opts.batch, opts.of, want, cfg.difficulty as AiMockDifficulty, cfg.role, avoid), maxTokens: 5000, temperature: 0.7, timeoutMs: 60_000, jsonSchema: APTITUDE_BATCH_JSON_SCHEMA }, generatedBatch);
    model = r.model;
    const cands: GeneratedQuestion[] = [];
    for (const raw of r.data.questions) {
      const parsed = generatedQuestionSchema.safeParse(raw);
      if (!parsed.success) {
        rejected.push({ statement: String((raw as { statement?: string })?.statement ?? "").slice(0, 120), issues: parsed.error.issues.slice(0, 2).map((i) => `${i.path.join(".")}: ${i.message}`) });
        continue;
      }
      const q = parsed.data;
      const issues = validateAptitudeQuestion(q);
      if (!plan.some((p) => p.category === q.category)) issues.push("category was not requested");
      if (avoid.some((a) => sameQuestion(a, q.statement)) || cands.some((c) => sameQuestion(c.statement, q.statement))) issues.push("duplicate of another question");
      if (issues.length) rejected.push({ statement: q.statement.slice(0, 120), issues });
      else cands.push(q);
    }
    // The model that writes a question also writes its key, and keys are sometimes wrong: a second pass that never sees the key must agree.
    const checked = await verifyAnswers(session, cands);
    calls += checked.calls;
    rejected.push(...checked.bad);
    const picked = pickByPlan(checked.ok, plan, slots);
    if (picked.length < (opts.min ?? 0)) throw new AppError(502, "aptitude_batch_short", `Only ${picked.length} usable questions in batch ${opts.batch}.`);
    return picked.map((q) => ({ ...q, checked: true }));
  }, batchRetry);
  return { accepted, rejected, model, calls };
}

/** Takes up to `slots` questions, honouring each category's count first and filling any gap from the leftovers. */
function pickByPlan(ok: GeneratedQuestion[], plan: Array<{ category: string; n: number }>, slots: number): GeneratedQuestion[] {
  const left = [...ok];
  const picked: GeneratedQuestion[] = [];
  for (const p of plan) {
    for (let k = 0; k < p.n; k++) {
      const i = left.findIndex((q) => q.category === p.category);
      if (i >= 0) picked.push(...left.splice(i, 1));
    }
  }
  while (picked.length < slots && left.length) picked.push(left.shift()!);
  return picked;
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

/** Appends one batch to the deck. Orders continue from what is already stored, so batches must be committed one at a time. */
export async function appendAptitudeBatch(session: SessionDoc, items: Array<GeneratedQuestion & { checked: boolean }>): Promise<number> {
  const have = await AiMockQuestion.countDocuments({ sessionId: session._id });
  const rows = shuffle(items).map((q, i) => {
    const a = arrangeOptions(q);
    return {
      sessionId: session._id,
      userId: session.userId,
      qid: `q-${randomUUID().slice(0, 8)}`,
      order: have + i + 1,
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
  await AiMockQuestion.insertMany(rows);
  return have + rows.length;
}

interface Generation {
  status: "generating" | "ready" | "partial";
  batchesDone: number;
  batchesTotal: number;
  target: number;
  loaded: number;
  failedBatches: number[];
  topups: number;
  model: string;
  calls: number;
  rejected: number;
  rejectedSample: RejectedQuestion[];
  validated: number;
  deterministicChecks: number;
}

/**
 * Builds the deck in batches. The first batch opens the round (the student starts within seconds); the rest are
 * generated one after another in the background and appended. A failed batch is skipped, and a final top-up covers any
 * shortfall. Stops as soon as the round is no longer in progress (submitted, abandoned, expired).
 */
export async function runAptitudeGeneration(session: SessionDoc): Promise<void> {
  const id = session._id;
  const target = AIMOCK_LENGTHS[session.config.length as keyof typeof AIMOCK_LENGTHS].aptitudeQuestions;
  const batches = planAptitudeBatches(target);
  const prev = (session.rounds?.aptitude?.generation ?? {}) as Partial<Generation>;
  const gen: Generation = {
    status: "generating", batchesDone: session.state === "APTITUDE_IN_PROGRESS" ? prev.batchesDone ?? 0 : 0, batchesTotal: batches.length, target, loaded: 0,
    failedBatches: prev.failedBatches ?? [], topups: prev.topups ?? 0, model: prev.model ?? "", calls: prev.calls ?? 0, rejected: prev.rejected ?? 0, rejectedSample: prev.rejectedSample ?? [], validated: 0, deterministicChecks: 0,
  };
  if (gen.batchesDone === 0) await AiMockQuestion.deleteMany({ sessionId: id }); // a retried generation starts from an empty deck
  const inProgress = async () => (await AiMockSession.findById(id).select("state"))?.state === "APTITUDE_IN_PROGRESS";
  const statements = async () => (await AiMockQuestion.find({ sessionId: id }).select("statement").lean()).map((q) => q.statement as string);
  const absorb = (r: BatchResult) => {
    gen.model = r.model || gen.model;
    gen.calls += r.calls;
    gen.rejected += r.rejected.length;
    gen.rejectedSample = [...gen.rejectedSample, ...r.rejected].slice(0, 5);
  };
  const save = async (loaded: number) => {
    gen.loaded = loaded;
    gen.validated = loaded;
    gen.deterministicChecks = loaded;
    await AiMockSession.updateOne({ _id: id, state: "APTITUDE_IN_PROGRESS" }, { $set: { "rounds.aptitude.generation": gen, "rounds.aptitude.questionCount": loaded } });
  };

  for (let i = gen.batchesDone; i < batches.length; i++) {
    const first = i === 0;
    if (!first && !(await inProgress())) return;
    let result: BatchResult;
    try {
      result = await generateAptitudeBatch(session, batches[i], await statements(), { batch: i + 1, of: batches.length, min: first ? 3 : 0 });
    } catch (e) {
      if (first) throw e;
      gen.failedBatches.push(i + 1);
      gen.batchesDone = i + 1;
      await save(await AiMockQuestion.countDocuments({ sessionId: id }));
      continue;
    }
    absorb(result);
    gen.batchesDone = i + 1;
    if (first) {
      const loaded = await appendAptitudeBatch(session, result.accepted);
      const durationSec = AIMOCK_LENGTHS[session.config.length as keyof typeof AIMOCK_LENGTHS].aptitudeMinutes * 60;
      const now = new Date();
      gen.loaded = gen.validated = gen.deterministicChecks = loaded;
      await transition(session, "GENERATING_APTITUDE", "APTITUDE_IN_PROGRESS", {
        "rounds.aptitude.startedAt": now,
        "rounds.aptitude.deadlineAt": new Date(now.getTime() + durationSec * 1000),
        "rounds.aptitude.durationSec": durationSec,
        "rounds.aptitude.questionCount": loaded,
        "rounds.aptitude.generation": gen,
      });
      continue;
    }
    if (!(await inProgress())) return; // the student submitted while this batch was being written
    await save(await appendAptitudeBatch(session, result.accepted));
  }

  let loaded = await AiMockQuestion.countDocuments({ sessionId: id });
  if (loaded < target && gen.topups < 1 && (await inProgress())) {
    gen.topups++;
    const want = Math.min(target - loaded, 10);
    try {
      const r = await generateAptitudeBatch(session, planAptitudeBatches(want, want)[0], await statements(), { batch: batches.length + 1, of: batches.length });
      absorb(r);
      if (await inProgress()) loaded = await appendAptitudeBatch(session, r.accepted);
    } catch {
      /* the deck stays short: the round is still usable and the view says so */
    }
  }
  gen.status = loaded >= target ? "ready" : "partial";
  await save(loaded);
}

/** What the browser may see: never the answer key or the explanations. */
export async function aptitudeView(session: SessionDoc) {
  const [qs, rs] = await Promise.all([AiMockQuestion.find({ sessionId: session._id }).sort({ order: 1 }).lean(), AiMockResponse.find({ sessionId: session._id }).lean()]);
  return {
    questions: qs.map((q) => ({ qid: q.qid, order: q.order, statement: q.statement, options: q.options, topic: q.topic, category: q.category, difficulty: q.difficulty, marks: q.marks, expectedSeconds: q.expectedSeconds })),
    responses: Object.fromEntries(rs.map((r) => [r.qid, { selected: r.selected ?? null, marked: r.marked, timeSpentSec: r.timeSpentSec }])),
    deadlineAt: session.rounds?.aptitude?.deadlineAt ?? null,
    durationSec: session.rounds?.aptitude?.durationSec ?? null,
    generation: generationView(session, qs.length),
    serverNow: new Date().toISOString(),
  };
}

/** Older sessions stored no status: their deck was complete when the round opened. */
function generationView(session: SessionDoc, loaded: number) {
  const g = (session.rounds?.aptitude?.generation ?? {}) as Partial<Generation>;
  const batchesTotal = g.batchesTotal ?? Math.ceil(loaded / 5);
  return { status: g.status ?? "ready", batchesDone: g.batchesDone ?? batchesTotal, batchesTotal, target: g.target ?? loaded, loaded, failedBatches: g.failedBatches ?? [] };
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
  const [all, rs] = await Promise.all([AiMockQuestion.find({ sessionId: session._id }).sort({ order: 1 }).lean(), AiMockResponse.find({ sessionId: session._id }).lean()]);
  // A batch that finished after the student submitted was never part of their score; keep review and score consistent.
  const delivered = (session.rounds?.aptitude?.result as { total?: number } | undefined)?.total;
  const qs = delivered ? all.slice(0, delivered) : all;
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
