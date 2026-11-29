import { z } from "zod";
import {
  AIMOCK_LENGTHS,
  codingAiEvaluationSchema,
  DEFAULT_CODING_RUBRIC,
  generatedChallengeSchema,
  outputsMatch,
  scoreCoding,
  verdictOf,
  type AiMockLanguage,
  type RunVerdict,
  type CodingRubric,
  type GeneratedChallenge,
} from "@praman/shared";
import { AiMockChallenge, AiMockSession, AiMockSubmission } from "../../db/models";
import { AppError } from "../../util/errors";
import { assertSandboxWorks, requireExecutor, runTests, type Executor, type TestIn, type TestSetResult } from "./executor";
import type { InterviewContext } from "./context";
import { llmJson, sanitiseUntrusted, UNTRUSTED_RULE } from "./llm";
import { chargeExec, chargeLlm, errMessage, transition, type SessionDoc } from "./session";

export const LIMITS: Record<AiMockLanguage, { timeMs: number; memoryMb: number }> = {
  python: { timeMs: 4000, memoryMb: 256 },
  javascript: { timeMs: 3000, memoryMb: 256 },
  typescript: { timeMs: 5000, memoryMb: 384 },
  java: { timeMs: 5000, memoryMb: 384 },
  cpp: { timeMs: 3000, memoryMb: 256 },
};
export const MAX_CODE_BYTES = 40_000;

/** Every role gets classic data-structures-and-algorithms problems: the same plain, abstract kind a campus coding round uses. */
export const DSA_TOPICS = [
  "Arrays and hashing (frequency counts, duplicates, two-sum style)",
  "Strings (palindromes, anagrams, valid parentheses, character counts)",
  "Two pointers or sliding window on an array or string",
  "Sorting and binary search",
  "Stacks and queues",
  "Simple recursion or beginner dynamic programming (fibonacci style, climbing stairs, max subarray)",
  "Prefix sums and simple array maths",
  "Grids and matrices (traversal, counting)",
];
/** A stable topic per attempt and challenge: a different one for each challenge, and not the same first topic for everybody. */
export function dsaTopicFor(seed: string, index: number): string {
  let h = 2166136261; // FNV-1a, then mixed so that neighbouring ids do not land on neighbouring topics
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  h ^= h >>> 15;
  h = Math.imul(h, 2246822519) >>> 0;
  return DSA_TOPICS[(h + index) % DSA_TOPICS.length];
}

export function starterFor(lang: AiMockLanguage, title: string): string {
  const head = `Challenge: ${title}`;
  switch (lang) {
    case "python":
      return `# ${head}\n# Read the input from stdin and print the answer to stdout.\nimport sys\n\n\ndef solve(lines):\n    # TODO: implement\n    return ""\n\n\nif __name__ == "__main__":\n    lines = sys.stdin.read().split("\\n")\n    print(solve(lines))\n`;
    case "javascript":
      return `// ${head}\n// Read the input from stdin and print the answer to stdout.\nconst lines = require("fs").readFileSync(0, "utf8").split("\\n");\n\nfunction solve(lines) {\n  // TODO: implement\n  return "";\n}\n\nconsole.log(solve(lines));\n`;
    case "typescript":
      return `// ${head}\n// Read the input from stdin and print the answer to stdout.\nimport * as fs from "fs";\nconst lines: string[] = fs.readFileSync(0, "utf8").split("\\n");\n\nfunction solve(lines: string[]): string {\n  // TODO: implement\n  return "";\n}\n\nconsole.log(solve(lines));\n`;
    case "java":
      return `// ${head}\n// Read the input from stdin and print the answer to stdout.\nimport java.util.*;\nimport java.io.*;\n\npublic class Main {\n    public static void main(String[] args) throws IOException {\n        BufferedReader br = new BufferedReader(new InputStreamReader(System.in));\n        List<String> lines = new ArrayList<>();\n        String line;\n        while ((line = br.readLine()) != null) lines.add(line);\n        // TODO: implement\n        System.out.println("");\n    }\n}\n`;
    case "cpp":
      return `// ${head}\n// Read the input from stdin and print the answer to stdout.\n#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    ios::sync_with_stdio(false);\n    cin.tie(nullptr);\n    // TODO: implement\n    cout << "" << "\\n";\n    return 0;\n}\n`;
  }
}

export function challengePrompt(ctx: InterviewContext, type: string, difficulty: string, prior: string[], priorSession: string, index: number) {
  return {
    system:
      "You design machine-coding test problems for campus placement assessments. Every problem is solved by a program that reads ALL input from stdin and prints the result to stdout, so it can be graded in any language. " +
      "You also write a correct Python 3 reference solution and exact expected outputs. " +
      UNTRUSTED_RULE +
      " Reply with JSON only.",
    user:
      `Create ONE ${difficulty} coding challenge (challenge ${index + 1}). Type: a classic data structures and algorithms problem. Topic: ${type}.\n` +
      `Keep it simple and abstract, like a LeetCode Easy (for intermediate, an easy-to-medium one; for advanced, a medium one): one core idea, solvable in under 30 lines with general programming knowledge and no external libraries. ` +
      `State it in plain terms about an array, a string, a grid or numbers, in at most 4 or 5 sentences. NO business story or scenario (no registrations, APIs, databases, orders, users or events), no real-world framing and no tricky wording.\n` +
      (priorSession ? `Earlier performance in this attempt: ${priorSession}. Calibrate difficulty accordingly.\n` : "") +
      (prior.length ? `Do NOT reuse these titles/ideas: ${prior.join("; ")}.\n` : "") +
      `Requirements:\n- Fully specify the input format and output format. Output must be deterministic and unique for each input (no "any valid answer" problems).\n` +
      `- constraints: realistic bounds (a reasonable solution runs well within 2 seconds).\n- samples: 1-2 worked examples with exact stdin and stdout.\n` +
      `- publicTests: 3-4 tests the student can see (include the samples). hiddenTests: 6-10 tests including edge cases (minimum size, duplicates, boundaries). Each test is {"input": exact stdin, "expected": exact stdout}. Keep each input under 400 characters: small and medium hand-written inputs only. EVERY value in the JSON must be a plain literal string (write newlines as \\n). NEVER put code, string concatenation, repetition or generator expressions inside the JSON, and never ask for huge inputs.\n` +
      `- referenceSolution: a correct, efficient Python 3 program reading stdin and printing stdout. Its output on every test input MUST equal that test's expected value.\n` +
      `- expectedTimeComplexity and expectedSpaceComplexity like "O(n log n)".\n- rubricNotes: what a strong solution does (algorithm choice, edge cases).\n- topic: short topic name; skillTags: up to 4 relevant skills.\n` +
      `Return JSON: {"title","statement","inputSpec","outputSpec","constraints":[string],"samples":[{"input","output","explanation"}],"publicTests":[{"input","expected"}],"hiddenTests":[{"input","expected"}],"referenceSolution","expectedTimeComplexity","expectedSpaceComplexity","topic","skillTags":[string],"challengeType","rubricNotes","hints":[string]}`,
    maxTokens: 7000,
    temperature: 0.35,
  };
}

export interface ValidatedChallenge {
  challenge: GeneratedChallenge;
  publicTests: TestIn[];
  hiddenTests: TestIn[];
  rejectedTests: number;
}

/**
 * The reference solution runs inside the sandbox against every AI-written test. A test survives only if the reference
 * output equals the expected output, so a wrong expected value (or a wrong reference) never reaches a student.
 */
export async function validateAgainstReference(ex: Executor, ch: GeneratedChallenge): Promise<ValidatedChallenge> {
  const all: Array<{ t: TestIn; pub: boolean }> = [...ch.publicTests.map((t) => ({ t, pub: true })), ...ch.hiddenTests.map((t) => ({ t, pub: false }))];
  const run = await runTests(ex, { language: "python", code: ch.referenceSolution, tests: all.map((a) => a.t), timeLimitMs: 5000, memoryLimitMb: 256 });
  if (!run.compile.ok) throw new AppError(502, "challenge_invalid", `The reference solution did not compile: ${run.compile.output.slice(0, 160)}`);
  const keep = all.filter((_, i) => run.results[i].passed);
  const publicTests = keep.filter((k) => k.pub).map((k) => k.t);
  const hiddenTests = keep.filter((k) => !k.pub).map((k) => k.t);
  const rejectedTests = all.length - keep.length;
  // The samples shown in the statement must also be right.
  for (const s of ch.samples) {
    const r = await ex.run({ language: "python", code: ch.referenceSolution, stdin: s.input, timeLimitMs: 5000, memoryLimitMb: 256 });
    if (r.status !== "ok" || !outputsMatch(r.stdout, s.output)) throw new AppError(502, "challenge_invalid", "A sample in the statement disagrees with the reference solution.");
  }
  if (publicTests.length < 2 || hiddenTests.length < 3 || rejectedTests > all.length * 0.4) {
    throw new AppError(502, "challenge_invalid", `Too many generated tests disagreed with the reference solution (${rejectedTests} of ${all.length}).`);
  }
  return { challenge: ch, publicTests, hiddenTests, rejectedTests };
}

type MadeChallenge = Awaited<ReturnType<typeof generateOne>>;
const FATAL = ["ai_not_configured", "usage_limit", "executor_not_configured", "executor_unavailable"];

async function generateOne(ex: Executor, session: SessionDoc, ctx: InterviewContext, index: number, prior: string[], priorSession: string, signal?: AbortSignal) {
  const type = dsaTopicFor(String(session._id), index);
  let lastErr = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    if (signal?.aborted) throw new AppError(499, "aborted", "Generation was cancelled.");
    await chargeLlm(session._id);
    try {
      const r = await llmJson("coding_gen", { ...challengePrompt(ctx, type, session.config.difficulty, prior, priorSession, index), signal, timeoutMs: 60_000 }, generatedChallengeSchema);
      const v = await validateAgainstReference(ex, r.data);
      return { ...v, model: r.model, attempts: attempt + 1 };
    } catch (e) {
      lastErr = errMessage(e);
      if (e instanceof AppError && FATAL.includes(e.code)) throw e;
    }
  }
  throw new AppError(502, "coding_generation_failed", `Could not produce a valid coding challenge (${lastErr}).`);
}

/** Runs `n` identical attempts at once and keeps the first that succeeds; the others are cancelled. Cuts the slow tail of a single model call. */
async function hedged<T>(n: number, make: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const ctrls = Array.from({ length: n }, () => new AbortController());
  try {
    return await Promise.any(ctrls.map((c) => make(c.signal)));
  } catch (e) {
    const errs = (e as AggregateError).errors as unknown[];
    throw errs.find((x) => x instanceof AppError && FATAL.includes(x.code)) ?? errs[0] ?? e;
  } finally {
    for (const c of ctrls) c.abort();
  }
}

interface CodingGeneration { status: "generating" | "ready" | "partial"; challengesDone: number; challengesTotal: number; model: string; executor: string; rejectedTests: number; attempts: number[] }

async function insertChallenge(session: SessionDoc, m: MadeChallenge, order: number, ex: Executor): Promise<void> {
  const lang = session.config.language as AiMockLanguage;
  await AiMockChallenge.create({
    sessionId: session._id,
    userId: session.userId,
    order,
    title: m.challenge.title,
    statement: m.challenge.statement,
    inputSpec: m.challenge.inputSpec,
    outputSpec: m.challenge.outputSpec,
    constraints: m.challenge.constraints,
    samples: m.challenge.samples,
    starter: Object.fromEntries((["python", "javascript", "typescript", "java", "cpp"] as AiMockLanguage[]).map((l) => [l, starterFor(l, m.challenge.title)])),
    publicTests: m.publicTests,
    hiddenTests: m.hiddenTests,
    referenceSolution: m.challenge.referenceSolution,
    expectedTimeComplexity: m.challenge.expectedTimeComplexity,
    expectedSpaceComplexity: m.challenge.expectedSpaceComplexity,
    topic: m.challenge.topic,
    skillTags: m.challenge.skillTags,
    challengeType: m.challenge.challengeType,
    rubricNotes: m.challenge.rubricNotes,
    hints: m.challenge.hints,
    limits: LIMITS[lang],
    validation: { ok: true, executor: ex.kind, at: new Date(), rejectedTests: m.rejectedTests },
  });
}

/**
 * Challenge 1 is generated (two attempts at once), validated in the sandbox and opens the round; the remaining
 * challenges are generated one after another in the background and appended. A later failure leaves the round usable
 * ("partial"); only challenge 1 failing fails the session. Also resumes after a restart from the challenges already stored.
 */
export async function generateCoding(session: SessionDoc, ctx: InterviewContext): Promise<void> {
  const ex = requireExecutor();
  await assertSandboxWorks(ex, session.config.language as AiMockLanguage); // a restart can resume generation against a runner that has since broken
  const len = AIMOCK_LENGTHS[session.config.length as keyof typeof AIMOCK_LENGTHS];
  const n = len.codingChallenges;
  const apt = session.rounds?.aptitude?.result as { percent?: number } | undefined;
  const priorSession = apt?.percent !== undefined ? `aptitude round scored ${apt.percent}%` : "";
  const id = session._id;
  // A retry starts from a clean slate while the round is still closed: challenge 1 stored by a run that crashed before opening it would otherwise be skipped for ever.
  if ((await AiMockSession.findById(id).select("state"))?.state === "GENERATING_CODING_TEST") await AiMockChallenge.deleteMany({ sessionId: id });
  const stored = await AiMockChallenge.find({ sessionId: id }).sort({ order: 1 }).select("title").lean();
  const titles = stored.map((c) => c.title as string);
  const gen: CodingGeneration = { status: "generating", challengesDone: stored.length, challengesTotal: n, model: "", executor: ex.kind, rejectedTests: 0, attempts: [] };
  const inProgress = async () => (await AiMockSession.findById(id).select("state"))?.state === "CODING_IN_PROGRESS";
  const save = () => AiMockSession.updateOne({ _id: id, state: "CODING_IN_PROGRESS" }, { $set: { "rounds.coding.generation": gen } });

  if (!stored.length) {
    const first = await hedged(2, (signal) => generateOne(ex, session, ctx, 0, [], priorSession, signal));
    await insertChallenge(session, first, 1, ex);
    titles.push(first.challenge.title);
    gen.model = first.model;
    gen.challengesDone = 1;
    gen.rejectedTests = first.rejectedTests;
    gen.attempts = [first.attempts];
    const now = new Date();
    await transition(session, "GENERATING_CODING_TEST", "CODING_IN_PROGRESS", {
      "rounds.coding.startedAt": now,
      "rounds.coding.deadlineAt": new Date(now.getTime() + len.codingMinutes * 60 * 1000),
      "rounds.coding.durationSec": len.codingMinutes * 60,
      "rounds.coding.generation": gen,
    });
  }
  for (let i = gen.challengesDone; i < n; i++) {
    if (!(await inProgress())) return;
    try {
      const m = await generateOne(ex, session, ctx, i, titles, priorSession);
      if (!(await inProgress())) return; // the student finished the round while this one was being written
      await insertChallenge(session, m, i + 1, ex);
      titles.push(m.challenge.title);
      gen.challengesDone = i + 1;
      gen.rejectedTests += m.rejectedTests;
      gen.attempts.push(m.attempts);
      await save();
    } catch {
      break; // the round stays usable with what it has
    }
  }
  gen.status = gen.challengesDone >= n ? "ready" : "partial";
  await save();
}

// ---------------------------------------------------------------- what the browser sees

export async function codingView(session: SessionDoc) {
  const [chs, subs] = await Promise.all([AiMockChallenge.find({ sessionId: session._id }).sort({ order: 1 }).lean(), AiMockSubmission.find({ sessionId: session._id }).sort({ createdAt: 1 }).lean()]);
  return {
    challenges: chs.map((c) => {
      const mine = subs.filter((s) => String(s.challengeId) === String(c._id));
      const final = mine.find((s) => s.final);
      const lastRun = [...mine].reverse().find((s) => !s.final);
      return {
        id: String(c._id),
        order: c.order,
        title: c.title,
        statement: c.statement,
        inputSpec: c.inputSpec,
        outputSpec: c.outputSpec,
        constraints: c.constraints,
        samples: c.samples,
        publicTests: (c.publicTests ?? []).map((t, i) => ({ index: i, input: t.input, expected: t.expected })),
        hiddenTestCount: c.hiddenTests?.length ?? 0,
        starter: c.starter,
        expectedTimeComplexity: c.expectedTimeComplexity,
        expectedSpaceComplexity: c.expectedSpaceComplexity,
        topic: c.topic,
        hints: c.hints,
        limits: c.limits,
        draft: c.draft ? { language: c.draft.language, code: c.draft.code } : null,
        submission: final ? submissionView(final) : null,
        lastRun: lastRun ? submissionView(lastRun) : null,
      };
    }),
    generation: { status: "ready", challengesDone: chs.length, challengesTotal: chs.length, ...(session.rounds?.coding?.generation ?? {}) },
    deadlineAt: session.rounds?.coding?.deadlineAt ?? null,
    durationSec: session.rounds?.coding?.durationSec ?? null,
    serverNow: new Date().toISOString(),
  };
}

type SubLean = Awaited<ReturnType<typeof AiMockSubmission.findOne>> extends infer T ? NonNullable<T> | Record<string, unknown> : never;
/** Hidden-test results carry only pass/fail and status: never their input, expected output or stdout. */
export function submissionView(s: SubLean) {
  const x = s as unknown as {
    _id: unknown; kind: string; final: boolean; language: string; compile?: { ok: boolean; output: string }; passed?: number; total?: number; maxTimeMs?: number; maxMemoryKb?: number;
    results?: Array<{ index: number; public: boolean; passed: boolean; status: string; timeMs: number; memoryKb: number; stdout?: string; stderr?: string }>; score?: unknown; evaluation?: { status: string; data?: unknown; error?: string }; createdAt?: Date;
  };
  return {
    id: String(x._id),
    kind: x.kind,
    final: x.final,
    language: x.language,
    compile: x.compile ?? { ok: true, output: "" },
    verdict: x.total != null ? verdictOf(x.compile ?? { ok: true }, x.results ?? []) : null,
    passed: x.passed ?? null,
    total: x.total ?? null,
    maxTimeMs: x.maxTimeMs ?? 0,
    maxMemoryKb: x.maxMemoryKb ?? 0,
    results: (x.results ?? []).map((r) => (r.public ? r : { index: r.index, public: false, passed: r.passed, status: r.status, timeMs: r.timeMs, memoryKb: r.memoryKb })),
    score: x.score ?? null,
    evaluation: x.evaluation ? { status: x.evaluation.status, error: x.evaluation.error } : null,
    createdAt: x.createdAt,
  };
}

// ---------------------------------------------------------------- run and submit

const trunc = (s: string, n = 4000) => (s.length > n ? `${s.slice(0, n)}\n… (output truncated)` : s);

export function assertCodingOpen(session: SessionDoc): void {
  if (session.state !== "CODING_IN_PROGRESS") throw new AppError(409, "invalid_state", "The coding round is not in progress.");
  const dl = session.rounds?.coding?.deadlineAt;
  if (dl && Date.now() > new Date(dl).getTime() + 5000) throw new AppError(409, "time_up", "Time is up for the coding round.");
}

export async function saveDraft(session: SessionDoc, challengeId: string, language: string, code: string): Promise<void> {
  assertCodingOpen(session);
  await AiMockChallenge.updateOne({ _id: challengeId, sessionId: session._id }, { $set: { draft: { language, code: code.slice(0, MAX_CODE_BYTES), savedAt: new Date() } } });
}

export interface RunOutcome { kind: "tests" | "custom"; verdict: RunVerdict | null; submissionId?: string; compile: { ok: boolean; output: string }; results: Array<Record<string, unknown>>; passed: number; total: number; maxTimeMs: number; maxMemoryKb: number }

export async function runPublic(session: SessionDoc, ch: InstanceType<typeof AiMockChallenge>, language: AiMockLanguage, code: string, stdin?: string): Promise<RunOutcome> {
  assertCodingOpen(session);
  const ex = requireExecutor();
  const limits = LIMITS[language];
  if (stdin !== undefined) {
    await chargeExec(session._id);
    const r = await ex.run({ language, code, stdin: stdin.slice(0, 4000), timeLimitMs: limits.timeMs, memoryLimitMb: limits.memoryMb });
    const ok = r.status !== "compile_error";
    const verdict = r.status === "ok" ? null : verdictOf({ ok }, [{ passed: false, status: r.status }]);
    return { kind: "custom", verdict, compile: { ok, output: r.compileOutput }, results: [{ index: 0, public: true, passed: r.status === "ok", status: r.status, timeMs: r.timeMs, memoryKb: r.memoryKb, stdout: trunc(r.stdout), stderr: trunc(r.stderr) }], passed: r.status === "ok" ? 1 : 0, total: 1, maxTimeMs: r.timeMs, maxMemoryKb: r.memoryKb };
  }
  const tests = (ch.publicTests ?? []).map((t) => ({ input: t.input ?? "", expected: t.expected ?? "" }));
  await chargeExec(session._id, tests.length);
  const out = await runTests(ex, { language, code, tests, timeLimitMs: limits.timeMs, memoryLimitMb: limits.memoryMb });
  const results = out.results.map((r) => ({ index: r.index, public: true, passed: r.passed, status: r.status, timeMs: r.timeMs, memoryKb: r.memoryKb, expected: tests[r.index]?.expected ?? "", actual: trunc(r.stdout), stdout: trunc(r.stdout), stderr: trunc(r.stderr) }));
  const sub = await AiMockSubmission.create({ sessionId: session._id, challengeId: ch._id, userId: session.userId, kind: "run", final: false, language, code, compile: out.compile, results, passed: out.passed, total: out.total, maxTimeMs: out.maxTimeMs, maxMemoryKb: out.maxMemoryKb, executor: ex.kind });
  return { kind: "tests", verdict: verdictOf(out.compile, results), submissionId: String(sub._id), compile: out.compile, results, passed: out.passed, total: out.total, maxTimeMs: out.maxTimeMs, maxMemoryKb: out.maxMemoryKb };
}

/** Final submission: runs public and hidden tests once. A replay or double click returns the stored submission. */
export async function submitFinal(session: SessionDoc, ch: InstanceType<typeof AiMockChallenge>, language: AiMockLanguage, code: string): Promise<{ submission: ReturnType<typeof submissionView>; first: boolean }> {
  const existing = await AiMockSubmission.findOne({ challengeId: ch._id, final: true }).lean();
  if (existing) return { submission: submissionView(existing), first: false };
  assertCodingOpen(session);
  const ex = requireExecutor();
  // Claim the single final slot before running anything, so concurrent submits cannot both execute.
  const claimed = await AiMockSubmission.findOneAndUpdate(
    { challengeId: ch._id, final: true },
    { $setOnInsert: { sessionId: session._id, challengeId: ch._id, userId: session.userId, kind: "submit", final: true, language, code, evaluation: { status: "pending" } } },
    { upsert: true, new: false },
  );
  if (claimed) return { submission: submissionView(claimed), first: false };
  const pub = (ch.publicTests ?? []).map((t) => ({ input: t.input ?? "", expected: t.expected ?? "" }));
  const hid = (ch.hiddenTests ?? []).map((t) => ({ input: t.input ?? "", expected: t.expected ?? "" }));
  const limits = LIMITS[language];
  try {
    await chargeExec(session._id, pub.length + hid.length);
    const out = await runTests(ex, { language, code, tests: [...pub, ...hid], timeLimitMs: limits.timeMs, memoryLimitMb: limits.memoryMb });
    const results = out.results.map((r) => {
      const isPublic = r.index < pub.length;
      return { index: r.index, public: isPublic, passed: r.passed, status: r.status, timeMs: r.timeMs, memoryKb: r.memoryKb, ...(isPublic ? { expected: pub[r.index]?.expected ?? "", actual: trunc(r.stdout), stdout: trunc(r.stdout), stderr: trunc(r.stderr) } : {}) };
    });
    const saved = await AiMockSubmission.findOneAndUpdate(
      { challengeId: ch._id, final: true },
      { $set: { language, code, compile: out.compile, results, passed: out.passed, total: out.total, maxTimeMs: out.maxTimeMs, maxMemoryKb: out.maxMemoryKb, executor: ex.kind, evaluation: { status: "pending" } } },
      { new: true },
    );
    return { submission: submissionView(saved!), first: true };
  } catch (e) {
    await AiMockSubmission.deleteOne({ challengeId: ch._id, final: true, total: { $exists: false } }); // release the slot so the student can retry
    throw e;
  }
}

// ---------------------------------------------------------------- AI evaluation of a submission

const evalReq = codingAiEvaluationSchema;

/** Background. Executed results are the truth; the AI grades quality and explains. Its scores are capped by the pass ratio. */
export async function evaluateSubmission(session: SessionDoc, submissionId: string): Promise<void> {
  const sub = await AiMockSubmission.findById(submissionId);
  if (!sub || !sub.final) return;
  const ch = await AiMockChallenge.findById(sub.challengeId);
  if (!ch) return;
  const rubric = ((session.scoring as { coding?: CodingRubric })?.coding ?? DEFAULT_CODING_RUBRIC) as CodingRubric;
  const counts = { passed: sub.passed ?? 0, total: sub.total ?? 0 };
  try {
    await chargeLlm(session._id);
    const failed = (sub.results ?? []).filter((r) => !r.passed);
    const summary = {
      language: sub.language,
      passed: counts.passed,
      total: counts.total,
      publicPassed: (sub.results ?? []).filter((r) => r.public && r.passed).length,
      publicTotal: (sub.results ?? []).filter((r) => r.public).length,
      hiddenPassed: (sub.results ?? []).filter((r) => !r.public && r.passed).length,
      hiddenTotal: (sub.results ?? []).filter((r) => !r.public).length,
      failureStatuses: [...new Set(failed.map((f) => f.status))],
      compileOk: sub.compile?.ok ?? true,
      compileOutput: sub.compile?.ok === false ? sanitiseUntrusted(sub.compile?.output, 600) : "",
      maxTimeMs: sub.maxTimeMs,
      maxMemoryKb: sub.maxMemoryKb,
    };
    const out = await llmJson(
      "coding_eval",
      {
        system:
          "You review a student's coding-test submission. The EXECUTION RESULTS are measured by a sandbox and are the only source of truth about whether the code works; never claim the code passes tests it failed, and never claim it fails tests it passed. " +
          "You judge algorithm efficiency, code quality, edge-case handling and best practices, explain mistakes, and suggest improvements. " +
          UNTRUSTED_RULE +
          " Reply with JSON only.",
        user:
          `Problem: ${ch.title}\n${sanitiseUntrusted(ch.statement, 2500)}\nConstraints: ${(ch.constraints ?? []).join("; ")}\nExpected complexity: time ${ch.expectedTimeComplexity}, space ${ch.expectedSpaceComplexity}\nRubric notes: ${sanitiseUntrusted(ch.rubricNotes, 500)}\n` +
          `Reference approach (confidential, do not quote):\n${(ch.referenceSolution ?? "").slice(0, 3000)}\n\n` +
          `EXECUTION RESULTS (authoritative): ${JSON.stringify(summary)}\n\n` +
          `Student code (${sub.language}):\n<<<DATA\n${(sub.code ?? "").slice(0, 8000)}\nDATA>>>\n\n` +
          `Score each 0-100: efficiency (vs the expected complexity and the measured time), quality (readability, structure, naming), edgeCases (handling of empty/extreme/duplicate input; consider the hidden-test failures), bestPractices.\n` +
          `Give observedTimeComplexity and observedSpaceComplexity of THIS code, a summary, concrete mistakes, improvements and potentialBugs.\n` +
          `Return JSON: {"efficiency":number,"quality":number,"edgeCases":number,"bestPractices":number,"observedTimeComplexity":string,"observedSpaceComplexity":string,"summary":string,"mistakes":[string],"improvements":[string],"potentialBugs":[string]}`,
        maxTokens: 2200,
        temperature: 0.2,
      },
      evalReq,
    );
    const score = scoreCoding(counts, out.data, rubric);
    await AiMockSubmission.updateOne({ _id: sub._id }, { $set: { score, evaluation: { status: "ready", data: out.data, model: out.model } } });
  } catch (e) {
    // Without AI the score is functional correctness alone: tests still count in full, nothing is invented for the rest.
    const score = { ...scoreCoding(counts, null, { functional: 100, efficiency: 0, quality: 0, edgeCases: 0, bestPractices: 0 }), aiUnavailable: true };
    await AiMockSubmission.updateOne({ _id: sub._id }, { $set: { score, evaluation: { status: "failed", error: errMessage(e) } } });
  }
}

export interface CodingRoundResult {
  percent: number;
  submitted: number;
  challenges: number;
  passed: number;
  total: number;
  items: Array<{ challengeId: string; title: string; topic: string; skillTags: string[]; submitted: boolean; passed: number; total: number; score: unknown; evaluation: unknown; expected: { time: string; space: string } }>;
}

/** Combines per-challenge scores into the round result. Waits (returns null) while evaluations are still running. */
export async function settleCoding(session: SessionDoc): Promise<CodingRoundResult | null> {
  const [chs, finals] = await Promise.all([AiMockChallenge.find({ sessionId: session._id }).sort({ order: 1 }).lean(), AiMockSubmission.find({ sessionId: session._id, final: true }).lean()]);
  if (finals.some((f) => f.evaluation?.status === "pending" && f.total != null)) return null;
  const rubric = ((session.scoring as { coding?: CodingRubric })?.coding ?? DEFAULT_CODING_RUBRIC) as CodingRubric;
  const items = chs.map((c) => {
    const f = finals.find((x) => String(x.challengeId) === String(c._id));
    const submitted = Boolean(f && f.total != null);
    const score = submitted ? ((f!.score as { total: number } | undefined) ?? scoreCoding({ passed: f!.passed ?? 0, total: f!.total ?? 0 }, null, rubric)) : { total: 0 };
    return {
      challengeId: String(c._id),
      title: c.title ?? "",
      topic: c.topic ?? "",
      skillTags: c.skillTags ?? [],
      submitted,
      passed: f?.passed ?? 0,
      total: f?.total ?? (c.publicTests?.length ?? 0) + (c.hiddenTests?.length ?? 0),
      score,
      evaluation: f?.evaluation ?? null,
      expected: { time: c.expectedTimeComplexity ?? "", space: c.expectedSpaceComplexity ?? "" },
    };
  });
  const percent = items.length ? Math.round((items.reduce((a, i) => a + (i.score as { total: number }).total, 0) / items.length) * 10) / 10 : 0;
  return { percent, submitted: items.filter((i) => i.submitted).length, challenges: items.length, passed: items.reduce((a, i) => a + i.passed, 0), total: items.reduce((a, i) => a + i.total, 0), items };
}

export const challengeInput = z.object({ language: z.enum(["python", "javascript", "typescript", "java", "cpp"]), code: z.string().max(MAX_CODE_BYTES), stdin: z.string().max(4000).optional() });

export async function finishCoding(session: SessionDoc): Promise<SessionDoc> {
  const next = await transition(session, "CODING_IN_PROGRESS", "CODING_COMPLETED", { "rounds.coding.finishedAt": new Date() });
  // Challenges the student never submitted get no free pass: they score 0 (handled in settleCoding).
  await AiMockSession.updateOne({ _id: session._id }, { $set: { lastActiveAt: new Date() } });
  return next;
}

export type { TestSetResult };
