import { describe, expect, it } from "vitest";
import {
  interviewEvaluationSchema,
  canTransition,
  computeOverall,
  DEFAULT_SCORING,
  evalArithmetic,
  generatedQuestionSchema,
  normalizeOutput,
  optionNumber,
  phaseAt,
  sameQuestion,
  scoreAptitude,
  scoreCoding,
  scoreInterview,
  topicsBy,
  validateAptitudeQuestion,
  type GeneratedQuestion,
  generatedChallengeSchema,
} from "./aimock";

const q = (over: Partial<GeneratedQuestion> = {}): GeneratedQuestion => ({
  statement: "A train travels 120 km in 2 hours. What is its average speed in km/h?",
  options: ["50", "60", "70", "80"],
  correctIndex: 1,
  explanation: "Speed equals distance divided by time, so 120 / 2 = 60 km/h.",
  topic: "Time and distance",
  category: "Quantitative aptitude",
  difficulty: "beginner",
  marks: 1,
  expectedSeconds: 45,
  calc: { expression: "120/2", result: 60 },
  ...over,
});

describe("state machine", () => {
  it("allows the documented path and nothing else", () => {
    expect(canTransition("CREATED", "GENERATING_APTITUDE")).toBe(true);
    expect(canTransition("APTITUDE_IN_PROGRESS", "APTITUDE_COMPLETED")).toBe(true);
    expect(canTransition("CODING_COMPLETED", "INTERVIEW_LOBBY")).toBe(true);
    expect(canTransition("INTERVIEW_COMPLETED", "EVALUATING")).toBe(true);
    expect(canTransition("EVALUATING", "COMPLETED")).toBe(true);
    // skipping rounds, going backwards and leaving terminal states are all refused
    expect(canTransition("CREATED", "CODING_IN_PROGRESS")).toBe(false);
    expect(canTransition("APTITUDE_COMPLETED", "INTERVIEW_LOBBY")).toBe(false);
    expect(canTransition("COMPLETED", "CREATED")).toBe(false);
    expect(canTransition("ABANDONED", "APTITUDE_IN_PROGRESS")).toBe(false);
    expect(canTransition("EXPIRED", "CREATED")).toBe(false);
  });
});

describe("aptitude validation", () => {
  it("accepts a consistent question", () => {
    expect(generatedQuestionSchema.safeParse(q()).success).toBe(true);
    expect(validateAptitudeQuestion(q())).toEqual([]);
  });
  it("rejects duplicate options, a wrong calculation, two numerically equal options and 'all of the above'", () => {
    expect(validateAptitudeQuestion(q({ options: ["60", "60", "70", "80"] }))).toContain("duplicate options");
    expect(validateAptitudeQuestion(q({ calc: { expression: "120/2", result: 55 } })).join()).toMatch(/calculation check failed/);
    expect(validateAptitudeQuestion(q({ correctIndex: 0 })).join()).toMatch(/marked answer/);
    expect(validateAptitudeQuestion(q({ options: ["60", "60.0", "70", "80"] })).join()).toMatch(/same numeric value/);
    expect(validateAptitudeQuestion(q({ options: ["50", "60", "70", "All of the above"], calc: undefined })).join()).toMatch(/ambiguous/);
  });
  it("rejects an expression that cannot be evaluated safely", () => {
    expect(validateAptitudeQuestion(q({ calc: { expression: "process.exit(1)", result: 1 } })).join()).toMatch(/could not be evaluated/);
  });
  it("evaluates arithmetic without eval", () => {
    expect(evalArithmetic("2+3*4")).toBe(14);
    expect(evalArithmetic("(2+3)*4")).toBe(20);
    expect(evalArithmetic("2^3^2")).toBe(512);
    expect(evalArithmetic("sqrt(144)+1")).toBe(13);
    expect(evalArithmetic("10/4")).toBe(2.5);
    expect(evalArithmetic("1/0")).toBeNull();
    expect(evalArithmetic("alert(1)")).toBeNull();
    expect(optionNumber("Rs. 1,250")).toBe(1250);
    expect(optionNumber("3/4")).toBe(0.75);
    expect(optionNumber("None")).toBeNull();
  });
  it("detects near-duplicate statements", () => {
    expect(sameQuestion("What is the average speed of a train covering 120 km in 2 hours?", "What is the average speed of a train covering 120 km in 2 hours")).toBe(true);
    expect(sameQuestion("Find the next number in 2, 4, 8, 16", "Choose the synonym of abundant")).toBe(false);
  });
});

describe("objective scoring", () => {
  const keyed = [
    { qid: "a", topic: "Percentages", category: "Quantitative aptitude", marks: 1, correctIndex: 0, expectedSeconds: 60 },
    { qid: "b", topic: "Percentages", category: "Quantitative aptitude", marks: 2, correctIndex: 2, expectedSeconds: 60 },
    { qid: "c", topic: "Synonyms", category: "Verbal ability", marks: 1, correctIndex: 3, expectedSeconds: 30 },
    { qid: "d", topic: "Synonyms", category: "Verbal ability", marks: 1, correctIndex: 1, expectedSeconds: 30 },
  ];
  it("counts correct, incorrect and unattempted from the key only", () => {
    const s = scoreAptitude(keyed, { a: { selected: 0 }, b: { selected: 1 }, c: { selected: null } }, 120);
    expect(s).toMatchObject({ total: 4, attempted: 2, correct: 1, incorrect: 1, unattempted: 2, marks: 1, marksTotal: 5, percent: 20, accuracy: 50 });
    expect(s.byTopic.Percentages).toMatchObject({ correct: 1, total: 2 });
    expect(s.timing.ratio).toBe(0.7);
  });
  it("scores a perfect and an empty paper", () => {
    expect(scoreAptitude(keyed, { a: { selected: 0 }, b: { selected: 2 }, c: { selected: 3 }, d: { selected: 1 } }, 10).percent).toBe(100);
    expect(scoreAptitude(keyed, {}, 0).percent).toBe(0);
  });
  it("names strong and weak topics", () => {
    const s = scoreAptitude(keyed, { a: { selected: 0 }, b: { selected: 2 }, c: { selected: 0 }, d: { selected: 0 } }, 60);
    expect(topicsBy(s.byTopic, "strong")).toEqual(["Percentages"]);
    expect(topicsBy(s.byTopic, "weak")).toEqual(["Synonyms"]);
  });
});

describe("coding scoring", () => {
  it("lets tests decide functional score and caps AI dimensions when tests fail", () => {
    const perfectAi = { efficiency: 100, quality: 100, edgeCases: 100, bestPractices: 100 };
    const none = scoreCoding({ passed: 0, total: 10 }, perfectAi);
    expect(none.functional).toBe(0);
    expect(none.total).toBeLessThanOrEqual(25);
    expect(none.capped).toBe(true);
    const all = scoreCoding({ passed: 10, total: 10 }, perfectAi);
    expect(all.total).toBe(100);
    expect(all.capped).toBe(false);
    const half = scoreCoding({ passed: 5, total: 10 }, perfectAi);
    expect(half.total).toBeGreaterThan(none.total);
    expect(half.total).toBeLessThan(all.total);
  });
  it("uses a configurable rubric", () => {
    const ai = { efficiency: 0, quality: 0, edgeCases: 0, bestPractices: 0 };
    expect(scoreCoding({ passed: 10, total: 10 }, ai, { functional: 100, efficiency: 0, quality: 0, edgeCases: 0, bestPractices: 0 }).total).toBe(100);
  });
  it("normalises output only for trailing whitespace and line endings", () => {
    expect(normalizeOutput("1 2 \r\n3\n\n")).toBe("1 2\n3");
    expect(normalizeOutput("1  2")).not.toBe(normalizeOutput("1 2"));
  });
});

describe("interview scoring", () => {
  const cat = (category: string, score: number | null, insufficient = false) => ({ category: category as never, score, insufficientEvidence: insufficient, summary: "", evidence: [] });
  it("weights groups 30/25/20/15/10", () => {
    const all = ["technicalKnowledge", "conceptualUnderstanding", "practicalEngineering", "problemSolving", "reasoningQuality", "answerRelevance", "projectUnderstanding", "communicationClarity", "behavioural"].map((c) => cat(c, 8));
    expect(scoreInterview({ categories: all }).percent).toBe(80);
  });
  it("renormalises over groups with evidence and never invents the rest", () => {
    const s = scoreInterview({ categories: [cat("technicalKnowledge", 6), cat("behavioural", null, true), cat("communicationClarity", 10)] });
    expect(s.groups.behavioural).toBeNull();
    expect(s.groups.project).toBeNull();
    expect(s.percent).toBe(round((60 * 30 + 100 * 15) / 45));
  });
  it("returns null when nothing can be scored", () => {
    expect(scoreInterview({ categories: [cat("technicalKnowledge", null, true)] }).percent).toBeNull();
  });
});
const round = (n: number) => Math.round(n * 10) / 10;

describe("phases and overall", () => {
  it("moves through phases with the clock", () => {
    expect(phaseAt(0, 900)).toBe("introduction");
    expect(phaseAt(450, 900)).toBe("technical");
    expect(phaseAt(890, 900)).toBe("closing");
  });
  it("weights 25/35/40, renormalises missing rounds and labels the simulated outcome", () => {
    const full = computeOverall({ aptitude: 80, coding: 60, interview: 70 }, DEFAULT_SCORING.overall);
    expect(full.overall).toBe(round(80 * 0.25 + 60 * 0.35 + 70 * 0.4));
    expect(full.qualification.status).toBe("would_qualify");
    const weak = computeOverall({ aptitude: 80, coding: 10, interview: 70 });
    expect(weak.qualification.status).toBe("would_not_qualify");
    expect(weak.qualification.rounds.coding).toBe("fail");
    expect(weak.readiness!).toBeLessThan(weak.overall!);
    const partial = computeOverall({ aptitude: 80, coding: null, interview: null });
    expect(partial.overall).toBe(80);
    expect(partial.qualification.status).toBe("incomplete");
    expect(computeOverall({ aptitude: null, coding: null, interview: null }).overall).toBeNull();
  });
});

describe("model-written text is trimmed, not rejected", () => {
  it("accepts an interview evaluation with over-long strings and too many items, and keeps quotes verbatim", () => {
    const long = (n: number) => "x".repeat(n);
    const quote = "I fixed part of it by keeping a queue of pending operations";
    const parsed = interviewEvaluationSchema.parse({
      categories: [{ category: "technicalKnowledge", score: 7, insufficientEvidence: false, summary: long(900), evidence: [1, 2, 3, 4, 5, 6].map(() => ({ quote, note: long(500) })) }],
      questions: [],
      strongAnswers: [long(400), "ok"],
      weakAnswers: [long(301)],
      missedConcepts: Array.from({ length: 14 }, (_, i) => `concept ${i}`),
      technicalFeedback: long(2000),
      communicationFeedback: "fine",
      recommendations: Array.from({ length: 12 }, () => "do more"),
      transcriptReliability: "good",
    });
    expect(parsed.strongAnswers[0]).toHaveLength(300);
    expect(parsed.categories[0].summary).toHaveLength(500);
    expect(parsed.categories[0].evidence).toHaveLength(4);
    expect(parsed.categories[0].evidence[0].quote).toBe(quote);
    expect(parsed.missedConcepts).toHaveLength(10);
    expect(parsed.recommendations).toHaveLength(8);
  });
  it("still rejects structurally wrong output", () => {
    expect(() => interviewEvaluationSchema.parse({ categories: [{ category: "nonsense", score: 5, summary: "x", evidence: [] }] })).toThrow();
  });
});

describe("generated coding challenge: a model that writes too many list items is trimmed, not rejected", () => {
  const base = {
    title: "Pair sum",
    statement: "Given a list of integers and a target, print the indices of two numbers that add up to the target.",
    inputSpec: "First line n, then n integers, then the target.",
    outputSpec: "Two indices separated by a space.",
    constraints: ["1 <= n <= 1000"],
    samples: [{ input: "4\n2 7 11 15\n9\n", output: "0 1\n", explanation: "2 + 7 = 9" }],
    publicTests: [{ input: "4\n2 7 11 15\n9\n", expected: "0 1" }, { input: "3\n3 2 4\n6\n", expected: "1 2" }],
    hiddenTests: Array.from({ length: 4 }, (_, i) => ({ input: `${i}\n`, expected: `${i}` })),
    referenceSolution: "import sys\nprint(sys.stdin.read())",
    expectedTimeComplexity: "O(n)",
    expectedSpaceComplexity: "O(n)",
    topic: "Hashing",
  };
  it("keeps the first hints, skill tags, constraints, samples and tests up to the limit", () => {
    const r = generatedChallengeSchema.parse({
      ...base,
      hints: ["a", "b", "c", "d", "e"],
      skillTags: Array.from({ length: 9 }, (_, i) => `t${i}`),
      constraints: Array.from({ length: 14 }, (_, i) => `c${i}`),
      samples: Array.from({ length: 5 }, () => base.samples[0]),
      publicTests: Array.from({ length: 9 }, () => base.publicTests[0]),
      hiddenTests: Array.from({ length: 22 }, (_, i) => ({ input: `${i}\n`, expected: `${i}` })),
    });
    expect(r.hints).toEqual(["a", "b", "c"]);
    expect(r.skillTags).toHaveLength(6);
    expect(r.constraints).toHaveLength(10);
    expect(r.samples).toHaveLength(3);
    expect(r.publicTests).toHaveLength(6);
    expect(r.hiddenTests).toHaveLength(16);
  });
  it("still rejects a challenge with too few tests", () => {
    expect(generatedChallengeSchema.safeParse({ ...base, hiddenTests: base.hiddenTests.slice(0, 1) }).success).toBe(false);
  });
});
