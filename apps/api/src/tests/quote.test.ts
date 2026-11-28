import { describe, expect, it } from "vitest";
import { evaluateSession, validateGrade, type Grade } from "../ai/grader";
import { pickChunk } from "../modules/viva/chunk";

const snippet = ["function add(a, b) {", "  return a + b;", "}"].join("\n");
const ok = (id: string, score: number, confidence = 0.9): Grade =>
  validateGrade(id, { score, quotes: ["return a + b;"], confidence, rationale: "ok" }, snippet);

describe("quote validation", () => {
  it("accepts quotes that are exact substrings", () => {
    const g = validateGrade("q1", { score: 3, quotes: ["function add(a, b) {"], confidence: 0.9, rationale: "r" }, snippet);
    expect(g.quoteValid).toBe(true);
    expect(g.score).toBe(3);
  });

  it("discards a grade whose quote is not in the snippet (score 0, invalid)", () => {
    const g = validateGrade("q1", { score: 3, quotes: ["return a * b;"], confidence: 0.95, rationale: "r" }, snippet);
    expect(g.quoteValid).toBe(false);
    expect(g.score).toBe(0);
    expect(g.quotes).toEqual([]);
  });

  it("rejects a positive score with no quotes at all", () => {
    expect(validateGrade("q1", { score: 2, quotes: [], confidence: 0.9, rationale: "r" }, snippet).quoteValid).toBe(false);
    expect(validateGrade("q1", { score: 0, quotes: [], confidence: 0.9, rationale: "r" }, snippet).quoteValid).toBe(true);
  });

  it("an invalid quote routes the session to needs_review even with a high total", () => {
    const bad = validateGrade("q5", { score: 3, quotes: ["nope"], confidence: 0.9, rationale: "r" }, snippet);
    const { outcome, total } = evaluateSession([ok("q1", 3), ok("q2", 3), ok("q3", 3), ok("q4", 3), bad]);
    expect(outcome).toBe("needs_review");
    expect(total).toBe(12);
  });

  it("pass rule: >= 9/15 and no low confidence; low confidence routes to review", () => {
    expect(evaluateSession([3, 3, 3, 0, 0].map((s, i) => ok(`q${i}`, s))).outcome).toBe("passed_pending_review");
    expect(evaluateSession([3, 3, 2, 0, 0].map((s, i) => ok(`q${i}`, s))).outcome).toBe("failed"); // 8
    const low = [3, 3, 3, 3, 3].map((s, i) => ok(`q${i}`, s, i === 2 ? 0.39 : 0.9));
    expect(evaluateSession(low).outcome).toBe("needs_review");
  });
});

describe("pickChunk", () => {
  it("returns at most 80 lines and prefers code-dense windows", () => {
    const comments = Array.from({ length: 120 }, (_, i) => `// comment ${i}`);
    const code = Array.from({ length: 80 }, (_, i) => `const v${i} = compute(${i});`);
    const chunk = pickChunk([...comments, ...code].join("\n"));
    expect(chunk.split("\n").length).toBeLessThanOrEqual(80);
    expect(chunk).toContain("const v79");
  });
});
