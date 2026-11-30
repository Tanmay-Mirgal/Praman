// AI Mock Interview: pure, deterministic logic shared by the API and the web app.
// Nothing here calls a model. AI output is validated here before it is trusted, and scores are computed here from evidence.
import { z } from "zod";

// ---------------------------------------------------------------- configuration

export const AIMOCK_ROLES = [
  "Software Development Engineer",
  "Full-Stack Developer",
  "Frontend Developer",
  "Backend Developer",
  "AI/ML Engineer",
  "Data Analyst",
  "DevOps Engineer",
  "Mobile Application Developer",
] as const;
export type AiMockRole = (typeof AIMOCK_ROLES)[number];

export const AIMOCK_DIFFICULTIES = ["beginner", "intermediate", "advanced"] as const;
export type AiMockDifficulty = (typeof AIMOCK_DIFFICULTIES)[number];

export const AIMOCK_LANGUAGES = [
  { id: "python", label: "Python 3", monaco: "python", ext: "py" },
  { id: "javascript", label: "JavaScript (Node.js)", monaco: "javascript", ext: "js" },
  { id: "typescript", label: "TypeScript", monaco: "typescript", ext: "ts" },
  { id: "java", label: "Java", monaco: "java", ext: "java" },
  { id: "cpp", label: "C++", monaco: "cpp", ext: "cpp" },
] as const;
export type AiMockLanguage = (typeof AIMOCK_LANGUAGES)[number]["id"];
export const AIMOCK_LANGUAGE_IDS = AIMOCK_LANGUAGES.map((l) => l.id) as [AiMockLanguage, ...AiMockLanguage[]];

/** "Interview duration" presets. They size all three rounds together. */
export const AIMOCK_LENGTHS = {
  short: { label: "Short", aptitudeQuestions: 20, aptitudeMinutes: 25, codingChallenges: 1, codingMinutes: 30, interviewMinutes: 10 },
  standard: { label: "Standard", aptitudeQuestions: 30, aptitudeMinutes: 35, codingChallenges: 2, codingMinutes: 50, interviewMinutes: 15 },
  extended: { label: "Extended", aptitudeQuestions: 40, aptitudeMinutes: 45, codingChallenges: 2, codingMinutes: 60, interviewMinutes: 25 },
} as const;
export type AiMockLength = keyof typeof AIMOCK_LENGTHS;

export interface Persona {
  id: string;
  name: string; // fictional, synthetic interviewer
  title: string;
  interviewType: string;
  focus: string; // steers the interviewer prompt
  gender: "male" | "female"; // picks the 3D model and the voice set (voices.ts)
  avatarUrl: string; // Ready Player Me GLB served from apps/web/public
  tone: string;
  attire: { jacket: string; shirt: string; tie: string | null };
  room: "office" | "library" | "studio";
}

export const PERSONAS: Persona[] = [
  { id: "senior-swe", name: "Alex Morgan", title: "Senior Software Engineer", interviewType: "Technical interview", gender: "male", avatarUrl: "/ready_player_me_male_avatar__vrchatgame.glb", focus: "engineering depth: design decisions, data structures, debugging and practical coding judgement", tone: "calm, precise, curious", attire: { jacket: "#2b3445", shirt: "#e8edf5", tie: "#7a2630" }, room: "office" },
  { id: "eng-manager", name: "Rohan Nair", title: "Engineering Manager", interviewType: "Managerial and technical interview", gender: "male", avatarUrl: "/ready_player_me_male_avatar__vrchatgame.glb", focus: "ownership, trade-offs, collaboration on engineering teams, prioritisation and delivery", tone: "warm but probing", attire: { jacket: "#3b2f45", shirt: "#f3eef7", tie: null }, room: "studio" },
  { id: "tech-recruiter", name: "Daniel Reed", title: "Technical Recruiter", interviewType: "Screening interview", gender: "male", avatarUrl: "/ready_player_me_male_avatar__vrchatgame.glb", focus: "role fit, motivation, communication, and a light technical screen of the resume", tone: "friendly and efficient", attire: { jacket: "#4a4f58", shirt: "#ffffff", tie: "#2f5d8a" }, room: "library" },
  { id: "hr", name: "Vikram Iyer", title: "HR Interviewer", interviewType: "HR and behavioural interview", gender: "male", avatarUrl: "/ready_player_me_male_avatar__vrchatgame.glb", focus: "teamwork, conflict resolution, leadership, learning ability and professional communication", tone: "gentle, attentive", attire: { jacket: "#22483f", shirt: "#f2f6f4", tie: null }, room: "library" },
  { id: "ai-specialist", name: "Dr. Arjun Rao", title: "AI/ML Specialist", interviewType: "AI/ML technical interview", gender: "male", avatarUrl: "/ready_player_me_male_avatar__vrchatgame.glb", focus: "machine learning fundamentals, data handling, model evaluation, and how the student's ML projects were actually built", tone: "thoughtful, academic", attire: { jacket: "#1f3b57", shirt: "#e9f0f6", tie: null }, room: "studio" },
  { id: "senior-swe-f", name: "Priya Sharma", title: "Senior Software Engineer", interviewType: "Technical interview", gender: "female", avatarUrl: "/ready_player_me_female_avatar__vrchatgame.glb", focus: "engineering depth: design decisions, data structures, debugging and practical coding judgement", tone: "calm, precise, encouraging", attire: { jacket: "#2b3445", shirt: "#e8edf5", tie: null }, room: "office" },
  { id: "tech-recruiter-f", name: "Emily Carter", title: "Technical Recruiter", interviewType: "Screening interview", gender: "female", avatarUrl: "/ready_player_me_female_avatar__vrchatgame.glb", focus: "role fit, motivation, communication, and a light technical screen of the resume", tone: "friendly and efficient", attire: { jacket: "#4a4f58", shirt: "#ffffff", tie: null }, room: "office" },
];
export const personaById = (id: string): Persona => PERSONAS.find((p) => p.id === id) ?? PERSONAS[0];

export const AIMOCK_CONFIG_SCHEMA = z.object({
  role: z.enum(AIMOCK_ROLES),
  difficulty: z.enum(AIMOCK_DIFFICULTIES),
  persona: z.string().refine((id) => PERSONAS.some((p) => p.id === id), "Unknown interviewer persona"),
  language: z.enum(AIMOCK_LANGUAGE_IDS),
  length: z.enum(["short", "standard", "extended"]),
  /** Overrides the interview round's length (the length preset otherwise decides). */
  interviewMinutes: z.union([z.literal(15), z.literal(20), z.literal(25), z.literal(30)]).optional(),
});
export type AiMockConfig = z.infer<typeof AIMOCK_CONFIG_SCHEMA>;

// ---------------------------------------------------------------- session state machine

export const SESSION_STATES = [
  "CREATED",
  "GENERATING_APTITUDE",
  "APTITUDE_IN_PROGRESS",
  "APTITUDE_COMPLETED",
  "GENERATING_CODING_TEST",
  "CODING_IN_PROGRESS",
  "CODING_COMPLETED",
  "INTERVIEW_LOBBY",
  "INTERVIEW_IN_PROGRESS",
  "INTERVIEW_COMPLETED",
  "EVALUATING",
  "COMPLETED",
  "FAILED",
  "INTERRUPTED",
  "ABANDONED",
  "EXPIRED",
] as const;
export type SessionState = (typeof SESSION_STATES)[number];

const TERMINAL: SessionState[] = ["COMPLETED", "ABANDONED", "EXPIRED"];

const TRANSITIONS: Record<SessionState, SessionState[]> = {
  CREATED: ["GENERATING_APTITUDE", "ABANDONED", "EXPIRED"],
  GENERATING_APTITUDE: ["APTITUDE_IN_PROGRESS", "FAILED", "ABANDONED"],
  APTITUDE_IN_PROGRESS: ["APTITUDE_COMPLETED", "INTERRUPTED", "ABANDONED", "EXPIRED"],
  APTITUDE_COMPLETED: ["GENERATING_CODING_TEST", "CODING_COMPLETED", "ABANDONED", "EXPIRED"], // CODING_COMPLETED directly = Round 2 skipped because no code runner is available
  GENERATING_CODING_TEST: ["CODING_IN_PROGRESS", "FAILED", "ABANDONED"],
  CODING_IN_PROGRESS: ["CODING_COMPLETED", "INTERRUPTED", "ABANDONED", "EXPIRED"],
  CODING_COMPLETED: ["INTERVIEW_LOBBY", "ABANDONED", "EXPIRED"],
  INTERVIEW_LOBBY: ["INTERVIEW_IN_PROGRESS", "ABANDONED", "EXPIRED"],
  INTERVIEW_IN_PROGRESS: ["INTERVIEW_COMPLETED", "INTERRUPTED", "ABANDONED", "EXPIRED"],
  INTERVIEW_COMPLETED: ["EVALUATING"],
  EVALUATING: ["COMPLETED", "FAILED"],
  // FAILED and INTERRUPTED may only return to the state they came from; the server checks that.
  FAILED: ["GENERATING_APTITUDE", "GENERATING_CODING_TEST", "EVALUATING", "ABANDONED"],
  INTERRUPTED: ["APTITUDE_IN_PROGRESS", "CODING_IN_PROGRESS", "INTERVIEW_IN_PROGRESS", "ABANDONED", "EXPIRED"],
  COMPLETED: [],
  ABANDONED: [],
  EXPIRED: [],
};

export const canTransition = (from: SessionState, to: SessionState): boolean => TRANSITIONS[from]?.includes(to) ?? false;
export const isTerminalState = (s: SessionState): boolean => TERMINAL.includes(s);
export const isActiveState = (s: SessionState): boolean => !isTerminalState(s);

/** Which round a state belongs to, for the dashboard progress display. */
export function roundOfState(s: SessionState): 1 | 2 | 3 | 4 | null {
  if (["CREATED", "GENERATING_APTITUDE", "APTITUDE_IN_PROGRESS"].includes(s)) return 1;
  if (["APTITUDE_COMPLETED", "GENERATING_CODING_TEST", "CODING_IN_PROGRESS"].includes(s)) return 2;
  if (["CODING_COMPLETED", "INTERVIEW_LOBBY", "INTERVIEW_IN_PROGRESS"].includes(s)) return 3;
  if (["INTERVIEW_COMPLETED", "EVALUATING", "COMPLETED"].includes(s)) return 4;
  return null;
}

// ---------------------------------------------------------------- weights, cut-offs, rubrics (all configurable per session)

export interface OverallWeights { aptitude: number; coding: number; interview: number }
export const DEFAULT_OVERALL_WEIGHTS: OverallWeights = { aptitude: 0.25, coding: 0.35, interview: 0.4 };

/** What a campus process might require to move on. Used only for the "would have qualified" label. */
export interface Cutoffs { aptitude: number; coding: number; interview: number; overall: number }
export const DEFAULT_CUTOFFS: Cutoffs = { aptitude: 50, coding: 40, interview: 50, overall: 55 };

export interface CodingRubric { functional: number; efficiency: number; quality: number; edgeCases: number; bestPractices: number }
export const DEFAULT_CODING_RUBRIC: CodingRubric = { functional: 50, efficiency: 20, quality: 15, edgeCases: 10, bestPractices: 5 };

export interface InterviewWeights { technical: number; problemSolving: number; project: number; communication: number; behavioural: number }
export const DEFAULT_INTERVIEW_WEIGHTS: InterviewWeights = { technical: 30, problemSolving: 25, project: 20, communication: 15, behavioural: 10 };

export interface ScoringConfig { overall: OverallWeights; cutoffs: Cutoffs; coding: CodingRubric; interview: InterviewWeights }
export const DEFAULT_SCORING: ScoringConfig = { overall: DEFAULT_OVERALL_WEIGHTS, cutoffs: DEFAULT_CUTOFFS, coding: DEFAULT_CODING_RUBRIC, interview: DEFAULT_INTERVIEW_WEIGHTS };

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const round1 = (n: number) => Math.round(n * 10) / 10;

// ---------------------------------------------------------------- Round 1: aptitude

export const APTITUDE_CATEGORIES = [
  "Quantitative aptitude",
  "Logical reasoning",
  "Verbal ability",
  "Data interpretation",
  "Analytical reasoning",
  "Problem-solving",
] as const;

export const generatedQuestionSchema = z.object({
  statement: z.string().min(15).max(1200),
  options: z.array(z.string().min(1).max(240)).length(4),
  correctIndex: z.number().int().min(0).max(3),
  explanation: z.string().min(20).max(1800),
  topic: z.string().min(2).max(80),
  category: z.enum(APTITUDE_CATEGORIES),
  difficulty: z.enum(AIMOCK_DIFFICULTIES),
  marks: z.number().int().min(1).max(3).default(1),
  expectedSeconds: z.number().int().min(15).max(400),
  /** Optional deterministic check: an arithmetic expression and the value it must have. */
  calc: z.object({ expression: z.string().min(1).max(200), result: z.number().finite() }).optional(),
});
export type GeneratedQuestion = z.infer<typeof generatedQuestionSchema>;
export const generatedQuestionBatchSchema = z.object({ questions: z.array(z.unknown()).min(1).max(40) });

/** Small safe arithmetic evaluator: + - * / ^ ( ) sqrt() and decimals. Never uses eval. Returns null on anything else. */
export function evalArithmetic(expr: string): number | null {
  const src = expr.replace(/\s+/g, "").replace(/×/g, "*").replace(/÷/g, "/").replace(/,/g, "");
  let i = 0;
  const peek = () => src[i];
  function parseExpr(): number {
    let v = parseTerm();
    while (peek() === "+" || peek() === "-") {
      const op = src[i++];
      const r = parseTerm();
      v = op === "+" ? v + r : v - r;
    }
    return v;
  }
  function parseTerm(): number {
    let v = parsePow();
    while (peek() === "*" || peek() === "/") {
      const op = src[i++];
      const r = parsePow();
      v = op === "*" ? v * r : v / r;
    }
    return v;
  }
  function parsePow(): number {
    const base = parseUnary();
    if (peek() === "^") {
      i++;
      return Math.pow(base, parsePow());
    }
    return base;
  }
  function parseUnary(): number {
    if (peek() === "-") {
      i++;
      return -parseUnary();
    }
    if (peek() === "+") {
      i++;
      return parseUnary();
    }
    return parseAtom();
  }
  function parseAtom(): number {
    if (src.startsWith("sqrt(", i)) {
      i += 5;
      const v = parseExpr();
      if (src[i++] !== ")") throw new Error("paren");
      return Math.sqrt(v);
    }
    if (peek() === "(") {
      i++;
      const v = parseExpr();
      if (src[i++] !== ")") throw new Error("paren");
      return v;
    }
    const m = /^\d+(\.\d+)?/.exec(src.slice(i));
    if (!m) throw new Error("token");
    i += m[0].length;
    return parseFloat(m[0]);
  }
  try {
    const v = parseExpr();
    if (i !== src.length || !Number.isFinite(v)) return null;
    return v;
  } catch {
    return null;
  }
}

/** Reads the number out of an answer option such as "Rs. 1,250", "37.5%" or "3/4". Null when it is not numeric. */
export function optionNumber(opt: string): number | null {
  const t = opt.replace(/,/g, "").trim();
  const frac = /^(-?\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)/.exec(t.replace(/^[^\d-]+/, ""));
  if (frac && Number(frac[2]) !== 0) return Number(frac[1]) / Number(frac[2]);
  const m = /-?\d+(?:\.\d+)?/.exec(t);
  return m ? Number(m[0]) : null;
}

const norm = (s: string) => s.toLowerCase().replace(/[\s.,;:!?'"`]+/g, " ").trim();
const close = (a: number, b: number) => Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a), Math.abs(b));

/** Everything that makes a generated question unsafe to show. An empty list means it passed. */
export function validateAptitudeQuestion(q: GeneratedQuestion): string[] {
  const issues: string[] = [];
  const opts = q.options.map(norm);
  if (new Set(opts).size !== opts.length) issues.push("duplicate options");
  const nums = q.options.map(optionNumber);
  const allNumeric = nums.every((n) => n !== null);
  if (allNumeric && new Set(nums.map((n) => Math.round((n as number) * 1e6))).size !== nums.length) issues.push("options with the same numeric value");
  if (q.options.some((o) => /\b(all|none) of the above\b|\bboth (a|b|c|d)\b|\ball of these\b/i.test(o))) issues.push("option refers to other options (ambiguous)");
  if (/\bmore than one (correct )?(answer|option)\b|\bselect all\b|\bchoose all\b/i.test(q.statement)) issues.push("asks for more than one answer");
  if (/\balso (correct|valid|true)\b|\bboth .{0,30} (are|is) correct\b/i.test(q.explanation)) issues.push("explanation admits another correct option");
  if (q.calc) {
    const v = evalArithmetic(q.calc.expression);
    if (v === null) issues.push("calculation expression could not be evaluated");
    else {
      if (!close(v, q.calc.result)) issues.push(`calculation check failed (${q.calc.expression} = ${round1(v)}, claimed ${q.calc.result})`);
      const chosen = nums[q.correctIndex];
      if (allNumeric && chosen !== null && !close(chosen as number, v) && !close(chosen as number, v * 100) && !close((chosen as number) * 100, v)) {
        issues.push("the marked answer does not equal the computed value");
      }
      if (allNumeric) {
        const matches = nums.filter((n) => n !== null && close(n as number, v)).length;
        if (matches > 1) issues.push("more than one option equals the computed value");
      }
    }
  }
  return issues;
}

const tokens = (s: string) => new Set(norm(s).split(" ").filter((w) => w.length > 2));
export function sameQuestion(a: string, b: string): boolean {
  const x = tokens(a);
  const y = tokens(b);
  if (!x.size || !y.size) return false;
  let inter = 0;
  for (const t of x) if (y.has(t)) inter++;
  return inter / (x.size + y.size - inter) >= 0.8;
}

export interface AptitudeKeyed { qid: string; topic: string; category: string; marks: number; correctIndex: number; expectedSeconds: number }
export interface AptitudeResponseIn { selected: number | null; timeSpentSec?: number }
export interface TopicStat { correct: number; total: number; marks: number; marksTotal: number }

export interface AptitudeScore {
  total: number;
  attempted: number;
  correct: number;
  incorrect: number;
  unattempted: number;
  marks: number;
  marksTotal: number;
  percent: number;
  accuracy: number; // correct / attempted
  byTopic: Record<string, TopicStat>;
  byCategory: Record<string, TopicStat>;
  timing: { usedSec: number; expectedSec: number; avgPerQuestionSec: number; ratio: number };
}

export function scoreAptitude(keyed: AptitudeKeyed[], responses: Record<string, AptitudeResponseIn | undefined>, usedSec: number): AptitudeScore {
  const byTopic: Record<string, TopicStat> = {};
  const byCategory: Record<string, TopicStat> = {};
  let attempted = 0;
  let correct = 0;
  let marks = 0;
  let marksTotal = 0;
  let expectedSec = 0;
  for (const q of keyed) {
    const r = responses[q.qid];
    const answered = r?.selected !== null && r?.selected !== undefined;
    const right = answered && r!.selected === q.correctIndex;
    marksTotal += q.marks;
    expectedSec += q.expectedSeconds;
    if (answered) attempted++;
    if (right) {
      correct++;
      marks += q.marks;
    }
    for (const bucket of [(byTopic[q.topic] ??= { correct: 0, total: 0, marks: 0, marksTotal: 0 }), (byCategory[q.category] ??= { correct: 0, total: 0, marks: 0, marksTotal: 0 })]) {
      bucket.total++;
      bucket.marksTotal += q.marks;
      if (right) {
        bucket.correct++;
        bucket.marks += q.marks;
      }
    }
  }
  const total = keyed.length;
  return {
    total,
    attempted,
    correct,
    incorrect: attempted - correct,
    unattempted: total - attempted,
    marks,
    marksTotal,
    percent: marksTotal ? round1((marks / marksTotal) * 100) : 0,
    accuracy: attempted ? round1((correct / attempted) * 100) : 0,
    byTopic,
    byCategory,
    timing: { usedSec, expectedSec, avgPerQuestionSec: total ? Math.round(usedSec / total) : 0, ratio: expectedSec ? round1(usedSec / expectedSec) : 0 },
  };
}

export const topicsBy = (by: Record<string, TopicStat>, kind: "strong" | "weak", min = 2): string[] =>
  Object.entries(by)
    .filter(([, s]) => s.total >= min || Object.keys(by).length <= 3)
    .map(([t, s]) => ({ t, p: s.marksTotal ? s.marks / s.marksTotal : 0 }))
    .filter((x) => (kind === "strong" ? x.p >= 0.7 : x.p < 0.5))
    .sort((a, b) => (kind === "strong" ? b.p - a.p : a.p - b.p))
    .map((x) => x.t);

// ---------------------------------------------------------------- Round 2: coding

const testCaseSchema = z.object({ input: z.string().max(4000), expected: z.string().max(4000) });
export type CodingTestCase = z.infer<typeof testCaseSchema>;

/** A model that writes more list items than allowed should have the extras dropped, not the whole challenge thrown away. */
const upTo = <T extends z.ZodTypeAny>(item: T, min: number, max: number) =>
  z.preprocess((v) => (Array.isArray(v) ? v.slice(0, max) : v), z.array(item).min(min).max(max));

export const generatedChallengeSchema = z.object({
  title: z.string().min(3).max(120),
  statement: z.string().min(40).max(5000),
  inputSpec: z.string().min(5).max(1200),
  outputSpec: z.string().min(5).max(1200),
  constraints: upTo(z.string().max(300), 1, 10),
  samples: upTo(z.object({ input: z.string().max(2000), output: z.string().max(2000), explanation: z.string().max(600).default("") }), 1, 3),
  /** Each test is a complete stdin and the exact stdout a correct program prints. */
  publicTests: upTo(testCaseSchema, 2, 6),
  hiddenTests: upTo(testCaseSchema, 4, 16),
  /** The reference is Python 3 reading stdin and printing stdout. It is only ever run inside the sandbox. */
  referenceSolution: z.string().min(10).max(8000),
  /** How the AI wrote the tests: true means expected values should be re-derived from the reference, not trusted. */
  expectedTimeComplexity: z.string().min(2).max(80),
  expectedSpaceComplexity: z.string().min(2).max(80),
  topic: z.string().min(2).max(80),
  skillTags: upTo(z.string().max(40), 0, 6).default([]),
  challengeType: z.string().max(60).default("Data structures and algorithms"),
  rubricNotes: z.string().max(800).default(""),
  hints: upTo(z.string().max(300), 0, 3).default([]),
});
export type GeneratedChallenge = z.infer<typeof generatedChallengeSchema>;

/** Exact comparison after normalising line endings and trailing whitespace per line. */
export function normalizeOutput(s: string): string {
  return s.replace(/\r\n/g, "\n").split("\n").map((l) => l.replace(/\s+$/g, "")).join("\n").replace(/\n+$/g, "");
}
export const outputsMatch = (actual: string, expected: string): boolean => normalizeOutput(actual) === normalizeOutput(expected);

export interface CodingCounts { passed: number; total: number }
export interface CodingAiDims { efficiency: number; quality: number; edgeCases: number; bestPractices: number }
export interface CodingScore {
  functional: number; // 0-100
  dims: CodingAiDims; // as capped
  weights: CodingRubric;
  total: number; // 0-100
  capped: boolean;
}

/**
 * Functional correctness comes only from executed tests. The AI dimensions are advisory and are capped by the pass
 * ratio, so a program that fails its tests cannot score well by being well written.
 */
export function scoreCoding(counts: CodingCounts, ai: CodingAiDims | null, rubric: CodingRubric = DEFAULT_CODING_RUBRIC): CodingScore {
  const ratio = counts.total ? counts.passed / counts.total : 0;
  const cap = 100 * (0.25 + 0.75 * ratio);
  const raw = ai ?? { efficiency: 0, quality: 0, edgeCases: 0, bestPractices: 0 };
  const dims: CodingAiDims = {
    efficiency: clamp(raw.efficiency, 0, cap),
    quality: clamp(raw.quality, 0, cap),
    edgeCases: clamp(raw.edgeCases, 0, cap),
    bestPractices: clamp(raw.bestPractices, 0, cap),
  };
  const wsum = rubric.functional + rubric.efficiency + rubric.quality + rubric.edgeCases + rubric.bestPractices || 1;
  const functional = ratio * 100;
  const total =
    (functional * rubric.functional + dims.efficiency * rubric.efficiency + dims.quality * rubric.quality + dims.edgeCases * rubric.edgeCases + dims.bestPractices * rubric.bestPractices) / wsum;
  const capped = (Object.keys(dims) as Array<keyof CodingAiDims>).some((k) => dims[k] < raw[k]);
  return { functional: round1(functional), dims, weights: rubric, total: round1(total), capped };
}

/**
 * Model-written free text is trimmed to length instead of rejected. A coach that writes 310 characters where 300 are allowed
 * must not fail a whole evaluation; only structure (types, enums, scores) is enforced strictly.
 */
const softStr = (n: number) => z.string().transform((t) => (t.length > n ? t.slice(0, n) : t));
const softArr = <T extends z.ZodTypeAny>(item: T, n: number) => z.array(item).transform((a) => a.slice(0, n));

export const codingAiEvaluationSchema = z.object({
  efficiency: z.number().min(0).max(100),
  quality: z.number().min(0).max(100),
  edgeCases: z.number().min(0).max(100),
  bestPractices: z.number().min(0).max(100),
  observedTimeComplexity: softStr(100),
  observedSpaceComplexity: softStr(100),
  summary: softStr(900),
  mistakes: softArr(softStr(400), 8),
  improvements: softArr(softStr(400), 8),
  potentialBugs: softArr(softStr(400), 6).default([]),
});
export type CodingAiEvaluation = z.infer<typeof codingAiEvaluationSchema>;

// ---------------------------------------------------------------- Round 3: interview evaluation

export const INTERVIEW_CATEGORIES = [
  "technicalKnowledge",
  "conceptualUnderstanding",
  "projectUnderstanding",
  "problemSolving",
  "answerRelevance",
  "reasoningQuality",
  "communicationClarity",
  "practicalEngineering",
  "behavioural",
] as const;
export type InterviewCategory = (typeof INTERVIEW_CATEGORIES)[number];

export const INTERVIEW_CATEGORY_LABEL: Record<InterviewCategory, string> = {
  technicalKnowledge: "Technical knowledge",
  conceptualUnderstanding: "Conceptual understanding",
  projectUnderstanding: "Project understanding",
  problemSolving: "Problem-solving ability",
  answerRelevance: "Answer relevance",
  reasoningQuality: "Reasoning quality",
  communicationClarity: "Communication clarity",
  practicalEngineering: "Practical engineering knowledge",
  behavioural: "Behavioural competencies",
};

/** Which category belongs to which weighted group. */
export const INTERVIEW_GROUPS: Record<keyof InterviewWeights, InterviewCategory[]> = {
  technical: ["technicalKnowledge", "conceptualUnderstanding", "practicalEngineering"],
  problemSolving: ["problemSolving", "reasoningQuality", "answerRelevance"],
  project: ["projectUnderstanding"],
  communication: ["communicationClarity"],
  behavioural: ["behavioural"],
};

export const interviewEvaluationSchema = z.object({
  categories: z.array(
    z.object({
      category: z.enum(INTERVIEW_CATEGORIES),
      /** 0-10, or null when the transcript holds too little evidence. */
      score: z.number().min(0).max(10).nullable(),
      insufficientEvidence: z.boolean().default(false),
      summary: softStr(500),
      evidence: softArr(z.object({ quote: softStr(400), note: softStr(300) }), 4),
    }),
  ),
  questions: z.array(
    z.object({
      question: softStr(500),
      answerSummary: softStr(600),
      score: z.number().min(0).max(10).nullable(),
      verdict: z.enum(["strong", "adequate", "weak", "unanswered"]),
      feedback: softStr(600),
      /** What the student did well and what was missing, one sentence each. Absent on evaluations saved before these existed. */
      good: softStr(400).default(""),
      missing: softStr(400).default(""),
      improvedAnswer: softStr(900).default(""),
    }),
  ).transform((a) => a.slice(0, 30)),
  strongAnswers: softArr(softStr(300), 6),
  weakAnswers: softArr(softStr(300), 6),
  missedConcepts: softArr(softStr(120), 10),
  technicalFeedback: softStr(1200),
  communicationFeedback: softStr(800),
  recommendations: softArr(softStr(300), 8),
  transcriptReliability: z.enum(["good", "partial", "poor"]),
});
export type InterviewEvaluation = z.infer<typeof interviewEvaluationSchema>;

export interface InterviewScore {
  percent: number | null; // null = not enough evidence to score
  groups: Record<keyof InterviewWeights, number | null>; // 0-100
  usedWeights: number;
}

/** Weighted score over the groups that have evidence; weights are renormalised, never filled in with guesses. */
export function scoreInterview(ev: Pick<InterviewEvaluation, "categories">, weights: InterviewWeights = DEFAULT_INTERVIEW_WEIGHTS): InterviewScore {
  const byCat = new Map<InterviewCategory, number>();
  for (const c of ev.categories) if (c.score !== null && !c.insufficientEvidence) byCat.set(c.category, c.score);
  const groups = {} as Record<keyof InterviewWeights, number | null>;
  let num = 0;
  let den = 0;
  for (const g of Object.keys(INTERVIEW_GROUPS) as Array<keyof InterviewWeights>) {
    const vals = INTERVIEW_GROUPS[g].map((c) => byCat.get(c)).filter((v): v is number => v !== undefined);
    if (!vals.length) {
      groups[g] = null;
      continue;
    }
    const pct = (vals.reduce((a, b) => a + b, 0) / vals.length) * 10;
    groups[g] = round1(pct);
    num += pct * weights[g];
    den += weights[g];
  }
  return { percent: den > 0 ? round1(num / den) : null, groups, usedWeights: den };
}

// ---------------------------------------------------------------- interview phases (internal guidance only)

export const INTERVIEW_PHASES = [
  { id: "introduction", label: "Introduction", share: 0.08, goal: "Greet, introduce yourself, ask the student to introduce themselves, learn their education and technical interests." },
  { id: "projects", label: "Resume and projects", share: 0.27, goal: "Discuss specific projects and repositories from the profile: architecture, implementation decisions, challenges, the student's own contribution." },
  { id: "technical", label: "Technical assessment", share: 0.27, goal: "Role-specific technical questions, core concepts, programming knowledge, design questions and practical problem-solving." },
  { id: "scenario", label: "Scenario discussion", share: 0.18, goal: "Debugging scenarios, scalability challenges, real engineering decisions and trade-off analysis." },
  { id: "behavioural", label: "Behavioural and HR", share: 0.12, goal: "Teamwork, conflict resolution, leadership, learning ability and professional communication." },
  { id: "closing", label: "Closing", share: 0.08, goal: "Ask whether the student has questions, answer them naturally, thank them and close the interview." },
] as const;
export type InterviewPhaseId = (typeof INTERVIEW_PHASES)[number]["id"];

/** The phase the clock suggests. The interviewer may stay longer in a phase when the conversation needs it. */
export function phaseAt(elapsedSec: number, totalSec: number): InterviewPhaseId {
  const f = totalSec > 0 ? clamp(elapsedSec / totalSec, 0, 1) : 1;
  let acc = 0;
  for (const p of INTERVIEW_PHASES) {
    acc += p.share;
    if (f < acc) return p.id;
  }
  return "closing";
}

// ---------------------------------------------------------------- overall report

export interface RoundPercents { aptitude: number | null; coding: number | null; interview: number | null }

export interface OverallResult {
  overall: number | null;
  readiness: number | null;
  weights: OverallWeights; // as used (renormalised over the rounds that have a score)
  qualification: {
    status: "would_qualify" | "would_not_qualify" | "incomplete";
    rounds: Record<keyof RoundPercents, "pass" | "fail" | "not_scored">;
    note: string;
  };
}

export function computeOverall(r: RoundPercents, w: OverallWeights = DEFAULT_OVERALL_WEIGHTS, cut: Cutoffs = DEFAULT_CUTOFFS): OverallResult {
  const keys = ["aptitude", "coding", "interview"] as const;
  const have = keys.filter((k) => r[k] !== null);
  const wsum = have.reduce((a, k) => a + w[k], 0);
  const used = { aptitude: 0, coding: 0, interview: 0 } as OverallWeights;
  for (const k of have) used[k] = wsum ? round1((w[k] / wsum) * 1000) / 1000 : 0;
  const overall = have.length ? round1(have.reduce((a, k) => a + (r[k] as number) * used[k], 0)) : null;
  const lowest = have.length ? Math.min(...have.map((k) => r[k] as number)) : null;
  // Readiness is overall, pulled toward the weakest round, because one failed stage ends a real process.
  const readiness = overall === null || lowest === null ? null : round1(0.7 * overall + 0.3 * lowest);
  const rounds = {} as Record<keyof RoundPercents, "pass" | "fail" | "not_scored">;
  for (const k of keys) rounds[k] = r[k] === null ? "not_scored" : (r[k] as number) >= cut[k] ? "pass" : "fail";
  let status: OverallResult["qualification"]["status"] = "incomplete";
  if (have.length === 3) status = keys.every((k) => rounds[k] === "pass") && (overall as number) >= cut.overall ? "would_qualify" : "would_not_qualify";
  const note =
    status === "incomplete"
      ? "Not every round has a score yet, so there is no simulated outcome."
      : status === "would_qualify"
        ? "In a simulated process with these cut-offs you would have moved forward. This is practice: it never affects your real placement eligibility."
        : "In a simulated process with these cut-offs you would not have moved forward. Practising the weak areas below will change that. This never affects your real placement eligibility.";
  return { overall, readiness, weights: used, qualification: { status, rounds, note } };
}

/** Same set of fields the dashboard and the roadmap read from a finished session. */
export interface ReportSummary {
  overall: number | null;
  readiness: number | null;
  rounds: RoundPercents;
  strongest: string[];
  weakest: string[];
}
