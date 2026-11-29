import type { ExecRequest, ExecResult, Executor } from "../modules/aimock/executor";
import type { LlmDriver, LlmRequest } from "../modules/aimock/llm";

/**
 * Test doubles for the two external services. They exercise Praman's own logic (validation, state machine,
 * orchestration, scoring). They are NOT evidence that a real model or sandbox behaves well: that is covered by the
 * live checks documented in docs/AI_MOCK_INTERVIEW.md.
 */

let counter = 0;
const ADJ = ["quiet", "busy", "modern", "old", "small", "bright", "remote"];
const SHOP = ["bakery", "warehouse", "pharmacy", "library", "workshop", "kiosk", "cafeteria", "garage", "nursery", "studio", "market"];
const NOUN = ["crates", "baskets", "trays", "packets", "bundles", "cartons", "barrels", "pallets", "drawers", "jars", "sacks", "bins", "racks"];
const UNIT = ["apples", "pencils", "bottles", "tickets", "screws", "candles", "marbles", "books", "coins", "stamps", "tiles", "bulbs", "seeds", "cards"];

function aptitudeBatch(user: string) {
  // A batch asks for several categories at once: `N in the category "X"` per line. Older single-category prompts still work.
  const asks = [...user.matchAll(/(\d+) in the category "([^"]+)"/g)].map((m) => ({ n: Number(m[1]), category: m[2] }));
  if (!asks.length) asks.push({ n: Number(/Write (\d+) NEW/.exec(user)?.[1] ?? 5), category: /category "([^"]+)"/.exec(user)?.[1] ?? "Quantitative aptitude" });
  const questions: Array<Record<string, unknown>> = [];
  for (const { n, category } of asks) {
    for (let i = 0; i < n; i++) {
      counter++;
      const a = 10 + counter;
      const b = 3 + (counter % 7);
      const right = a * b;
      questions.push({
        statement: `A ${ADJ[counter % ADJ.length]} ${SHOP[counter % SHOP.length]} sells ${a} ${NOUN[counter % NOUN.length]} and each one holds ${b} ${UNIT[counter % UNIT.length]}. How many ${UNIT[counter % UNIT.length]} are there in total?`,
        options: [String(right + 1), String(right), String(right + 7), String(right - 2)],
        correctIndex: 1,
        explanation: `Multiply the boxes by the units in each box: ${a} x ${b} = ${right}.`,
        topic: category === "Verbal ability" ? "Vocabulary" : "Arithmetic",
        category,
        difficulty: "intermediate",
        marks: 1,
        expectedSeconds: 45,
        calc: { expression: `${a}*${b}`, result: right },
      });
    }
  }
  // Two defective questions that validation must reject.
  questions.push({ ...questions[0], statement: `Defective ${counter}: pick the right total of the boxes shown in the picture please`, options: ["5", "5", "6", "7"], correctIndex: 0, calc: undefined });
  questions.push({ ...questions[0], statement: `Defective wrong-math ${counter}: how many units are there in all the boxes put together?`, calc: { expression: "2*2", result: 5 } });
  return { questions };
}

const SUM_TESTS = (extraBad: boolean) => ({
  publicTests: [
    { input: "1 2\n", expected: "3" },
    { input: "10 20\n", expected: "30" },
    { input: "7 8\n", expected: "15" },
  ],
  hiddenTests: [
    { input: "0 0\n", expected: "0" },
    { input: "100 250\n", expected: "350" },
    { input: "-5 5\n", expected: "0" },
    { input: "999 1\n", expected: "1000" },
    { input: "42 58\n", expected: "100" },
    ...(extraBad ? [{ input: "5 5\n", expected: "11" }] : []),
  ],
});

function challenge(user: string) {
  const idx = Number(/challenge (\d+)\)/.exec(user)?.[1] ?? 1);
  return {
    title: `Add two numbers (${idx})`,
    statement: "Read two integers from standard input on one line and print their sum. Handle negative numbers and zero.",
    inputSpec: "One line with two integers a and b.",
    outputSpec: "A single integer: a + b.",
    constraints: ["-10^9 <= a, b <= 10^9"],
    samples: [{ input: "1 2\n", output: "3", explanation: "1 + 2 = 3" }],
    ...SUM_TESTS(idx === 1),
    referenceSolution: "# REFERENCE_SUM\na, b = map(int, input().split())\nprint(a + b)",
    expectedTimeComplexity: "O(1)",
    expectedSpaceComplexity: "O(1)",
    topic: "Basic I/O and arithmetic",
    skillTags: ["Python", "Data Structures"],
    challengeType: "Data structures and algorithms",
    rubricNotes: "Reads input correctly and handles negatives.",
    hints: [],
  };
}

const categoryNames = ["technicalKnowledge", "conceptualUnderstanding", "projectUnderstanding", "problemSolving", "answerRelevance", "reasoningQuality", "communicationClarity", "practicalEngineering", "behavioural"];

function interviewEval(user: string) {
  const studentLines = [...user.matchAll(/STUDENT: <<<DATA\n([\s\S]*?)\nDATA>>>/g)].map((m) => m[1]);
  const quote = (studentLines[0] ?? "").split(/\s+/).slice(0, 6).join(" ");
  return {
    categories: categoryNames.map((category) => ({ category, score: 7, insufficientEvidence: false, summary: "Reasonable.", evidence: [{ quote, note: "Stated in the interview." }, { quote: "this sentence was never said by the student at all", note: "fabricated" }] })),
    questions: [{ question: "Tell me about yourself.", answerSummary: "Student introduced themselves.", score: 7, verdict: "adequate", feedback: "Add one quantified result.", good: "Clear and friendly opening.", missing: "No concrete project or measurable outcome.", improvedAnswer: "A stronger answer names the stack and one measurable outcome." }],
    strongAnswers: ["Clear introduction"],
    weakAnswers: ["Scaling answer lacked numbers"],
    missedConcepts: ["Operational transforms", "caching"],
    technicalFeedback: "Solid fundamentals.",
    communicationFeedback: "Clear and structured.",
    recommendations: ["Practise explaining trade-offs."],
    transcriptReliability: "good",
  };
}

export const fakeLlm = {
  calls: [] as Array<{ kind: string; system: string; user: string; cue?: string; schema?: string }>,
  failNext: 0,
  /** Make every interviewer reply claim end:true (a model that ends the interview on its own). */
  forceEnd: false,
  /** Make the interviewer's model call fail for this cue (a provider outage during, say, the goodbye). */
  failCue: null as string | null,
  /** How many question variants the blinded assessment solver gets "wrong" (disagrees with the key). */
  assessmentFlip: 0,
  /** What the job-description parser "model" answers: an object (sent as JSON), a raw string, or null for a default. */
  jdReply: null as unknown,
  /** Emit the meta JSON without the ###META marker (a model that forgot the protocol). */
  metaWithoutMarker: false,
  /** Batch numbers of every aptitude generation call, in order (retries repeat the number). */
  aptitudeBatches: [] as number[],
  /** Awaited before an aptitude generation call is answered: block it, or throw to make that call fail. */
  beforeAptitude: null as null | ((info: { batch: number }) => Promise<void> | void),
  /** Coding generation calls: `n` counts calls in arrival order, `challenge` is the challenge number in the prompt. */
  codingCalls: 0,
  beforeCoding: null as null | ((info: { n: number; challenge: number; signal?: AbortSignal }) => Promise<void> | void),
  driver: {
    async complete(req: LlmRequest) {
      const sys = req.system;
      const user = req.user ?? "";
      let kind = "other";
      let out: unknown = {};
      let raw: string | null = null; // a reply sent verbatim instead of JSON.stringify(out)
      if (sys.includes("careful examinee")) {
        // Blinded verifier: solves the fake arithmetic questions itself, never looking at an answer key.
        kind = "aptitude_verify";
        const blocks = user.split(/Question \d+: /).slice(1);
        out = {
          answers: blocks.map((blk, i) => {
            const m = /sells (\d+) .*?holds (\d+)/s.exec(blk);
            const opts = [...blk.matchAll(/^\s+(\d)\) (.*)$/gm)].map((x) => x[2].trim());
            const right = m ? String(Number(m[1]) * Number(m[2])) : null;
            const idx = right === null ? -1 : opts.indexOf(right);
            return { n: i + 1, answerIndex: idx >= 0 ? idx : null };
          }),
        };
      } else if (sys.includes("fair, accurate multiple-choice tests")) {
        // Skill-assessment paper: the skill and count come from the prompt; the right answer is always the option starting "Right".
        kind = "assessment";
        const skill = /Skill: <<<SKILL\n([\s\S]*?)\nSKILL>>>/.exec(user)?.[1] ?? "Skill";
        const n = Number(/Write (\d+) questions/.exec(user)?.[1] ?? 7);
        out = {
          questions: Array.from({ length: n }, (_, i) => ({
            text: `Which statement about ${skill} is correct? Variant ${i}`,
            code: "",
            options: [`Wrong one ${skill} ${i}`, `Right ${skill} ${i}`, `Wrong two ${skill} ${i}`, `Wrong three ${skill} ${i}`],
            answerIndex: 1,
            explanation: `Because ${skill} variant ${i}.`,
          })),
        };
      } else if (sys.includes("job description parser")) {
        kind = "jd_parse";
        const reply: unknown = fakeLlm.jdReply;
        if (typeof reply === "string") raw = reply;
        out = reply ?? { mustHave: ["React", "Node.js"], goodToHave: ["Docker"], minCgpa: 7, maxBacklogs: 0, allowedBranches: ["CSE", "IT"], ctcLpa: 8, notes: "" };
      } else if (sys.includes("exam solver")) {
        kind = "assessment_verify";
        const blocks = user.split(/Question \d+: /).slice(1);
        out = {
          answers: blocks.map((blk, i) => {
            const opts = [...blk.matchAll(/^\s+(\d)\) (.*)$/gm)].map((x) => x[2].trim());
            const variant = Number(/Variant (\d+)/.exec(blk)?.[1] ?? -1);
            const right = opts.findIndex((o) => o.startsWith("Right"));
            // A solver that disagrees with the key on the first `assessmentFlip` variants.
            return { n: i + 1, answerIndex: variant >= 0 && variant < fakeLlm.assessmentFlip ? (right + 1) % 4 : right };
          }),
        };
      } else if (sys.includes("aptitude questions")) {
        kind = "aptitude";
        out = aptitudeBatch(user);
      }
      else if (sys.includes("machine-coding test problems")) {
        kind = "coding_gen";
        out = challenge(user);
      }
      else if (sys.includes("coding-test submission")) {
        kind = "coding_eval";
        out = { efficiency: 100, quality: 100, edgeCases: 100, bestPractices: 100, observedTimeComplexity: "O(1)", observedSpaceComplexity: "O(1)", summary: "Fine.", mistakes: ["none"], improvements: ["add comments"], potentialBugs: [] };
      } else if (sys.includes("independent interview assessor")) {
        kind = "interview_eval";
        out = interviewEval(user);
      }
      else if (sys.includes("answer triage")) {
        kind = "answer_check";
        const words = (/<<<DATA\n([\s\S]*?)\nDATA>>>/.exec(user)?.[1] ?? "").trim().split(/\s+/).filter(Boolean).length;
        out = { quality: words < 6 ? "weak" : words >= 18 ? "strong" : "ok", note: "fake triage" };
      }
      else if (sys.includes("aptitude coach")) {
        kind = "analysis";
        out = { summary: "Good.", reasoning: "Careful.", timeManagement: "Fine.", strongTopics: ["Arithmetic"], weakTopics: [], practiceAreas: ["DI"] };
      } else if (sys.includes("placement coach")) {
        kind = "plan";
        out = { topicsToRevise: ["Operational transforms"], codingProblemsToPractise: ["Two pointers"], conceptsToLearn: ["CRDTs"], projectImprovements: ["Add tests to the workspace project"], communicationExercises: ["Explain a project in two minutes"], resourceTopics: ["React"], summary: "Work on concurrency." };
      }
      fakeLlm.calls.push({ kind, system: sys, user, schema: req.jsonSchema?.name });
      if (kind === "coding_gen") {
        const n = ++fakeLlm.codingCalls;
        await fakeLlm.beforeCoding?.({ n, challenge: Number(/challenge (\d+)\)/.exec(user)?.[1] ?? 1), signal: req.signal });
      }
      if (kind === "aptitude") {
        const batch = Number(/Batch (\d+) of/.exec(user)?.[1] ?? 0);
        fakeLlm.aptitudeBatches.push(batch);
        await fakeLlm.beforeAptitude?.({ batch });
      }
      if (fakeLlm.failNext > 0 && kind === "aptitude") {
        fakeLlm.failNext--;
        return "not json at all";
      }
      return raw ?? JSON.stringify(out);
    },
    async *stream(req: LlmRequest): AsyncGenerator<string> {
      const last = (req.messages ?? [])[(req.messages ?? []).length - 1]?.content ?? "";
      const cue = /\b(GREET|FOLLOW-UP|NEXT QUESTION|WRAP UP|NUDGE|RESUME)\b/.exec(last)?.[1] ?? "ANSWER";
      fakeLlm.calls.push({ kind: "interview_turn", system: req.system, user: JSON.stringify(req.messages ?? []), cue });
      if (fakeLlm.failCue === cue) throw new Error("provider unavailable");
      let text: string;
      if (cue === "GREET") text = "Good morning, I am Alex. Could you introduce yourself and your technical background?";
      else if (cue === "WRAP UP") text = "That is all the time we have. Thank you, and good luck. Goodbye.";
      else if (cue === "RESUME") text = "Welcome back. Let us continue where we were.";
      else if (cue === "NUDGE") text = "Take your time. Would it help if I rephrased the question?";
      else {
        const spoken = last.replace(/<<<DATA|DATA>>>/g, "");
        const word = spoken.split(/[^A-Za-z]+/).filter((w) => w.length > 5).sort((a, b) => b.length - a.length)[0] ?? "that";
        text = `You mentioned ${word}. Could you explain how you used it? And what would break first at scale?`;
      }
      const forceEnd: boolean = fakeLlm.forceEnd;
      const bare: boolean = fakeLlm.metaWithoutMarker;
      const meta = `{"phase":"projects","covered":["intro"],"difficulty":"same","answerQuality":"ok","end":${forceEnd || cue === "WRAP UP"}}`;
      const full: string = text + (bare ? `\n${meta}` : `\n###META\n${meta}`);
      for (const piece of full.match(/.{1,12}/gs) ?? []) yield piece;
    },
  } satisfies LlmDriver,
  reset() {
    this.calls = [];
    this.failNext = 0;
    this.forceEnd = false;
    this.failCue = null;
    this.assessmentFlip = 0;
    this.jdReply = null;
    this.metaWithoutMarker = false;
    this.aptitudeBatches = [];
    this.beforeAptitude = null;
    this.codingCalls = 0;
    this.beforeCoding = null;
  },
};

export const fakeExecutor: Executor & { runs: number; broken: string | null } = {
  kind: "fake",
  runs: 0,
  /** When set, every run fails like a sandbox that answers but cannot execute (e.g. "Cannot run proxy, clone failed"). */
  broken: null,
  async health() {
    return true;
  },
  async run(req: ExecRequest): Promise<ExecResult> {
    fakeExecutor.runs++;
    const base = { stdout: "", stderr: "", compileOutput: "", timeMs: 12, memoryKb: 2048 };
    const code = req.code;
    if (fakeExecutor.broken) return { ...base, status: "runtime_error", stderr: fakeExecutor.broken };
    if (code.includes("SANDBOX_OK")) return { ...base, status: "ok", stdout: "ok\n" };
    if (code.includes("COMPILE_ERR")) return { ...base, status: "compile_error", compileOutput: "error: expected ';'" };
    if (code.includes("SLOW")) return { ...base, status: "timeout", timeMs: req.timeLimitMs };
    const nums = req.stdin.trim().split(/\s+/).map(Number);
    const sum = nums.reduce((a, b) => a + b, 0);
    if (code.includes("REFERENCE_SUM") || code.includes("CORRECT_SUM")) return { ...base, status: "ok", stdout: `${sum}\n` };
    if (code.includes("WRONG_SUM")) return { ...base, status: "ok", stdout: `${sum + 1}\n` };
    if (code.includes("CRASH")) return { ...base, status: "runtime_error", stderr: "Traceback: ZeroDivisionError" };
    return { ...base, status: "ok", stdout: "\n" };
  },
};
