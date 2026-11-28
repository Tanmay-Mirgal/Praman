import { describe, expect, it } from "vitest";
import { buildReport, scoreAptitude, scoreMachine, selectQuestions } from "./mock";

const pool = Array.from({ length: 60 }, (_, i) => ({ id: `q${i}`, topic: i % 2 ? "quant" : "sql", answerIndex: i % 4 }));

describe("mock drive", () => {
  it("is deterministic per student and different across students", () => {
    const a1 = selectQuestions(pool, 30, "alice", 1).map((q) => q.id);
    const a2 = selectQuestions(pool, 30, "alice", 1).map((q) => q.id);
    const b = selectQuestions(pool, 30, "bob", 1).map((q) => q.id);
    const a3 = selectQuestions(pool, 30, "alice", 2).map((q) => q.id);
    expect(a1).toEqual(a2);
    expect(a1).not.toEqual(b);
    expect(a1).not.toEqual(a3);
    expect(new Set(a1).size).toBe(30);
  });

  it("scores aptitude by topic and treats blanks as wrong", () => {
    const qs = [
      { id: "1", topic: "sql", answerIndex: 0 },
      { id: "2", topic: "sql", answerIndex: 1 },
      { id: "3", topic: "quant", answerIndex: 2 },
    ];
    const s = scoreAptitude(qs, [0, null, 2]);
    expect(s.score).toBe(2);
    expect(s.byTopic.sql).toEqual({ correct: 1, total: 2 });
  });

  it("clamps machine results to the real test count", () => {
    const m = scoreMachine([{ id: "p1", topic: "arrays", testCount: 4 }], [{ problemId: "p1", passed: 99 }]);
    expect(m.score).toBe(10);
    expect(scoreMachine([{ id: "p1", topic: "arrays", testCount: 4 }], []).score).toBe(0);
  });

  it("builds a report that names where marks were lost", () => {
    const r = buildReport({
      aptitude: { score: 1, total: 3, byTopic: { sql: { correct: 0, total: 2 }, quant: { correct: 1, total: 1 } } },
      machine: { score: 5, total: 10, problems: [{ topic: "arrays", passed: 2, testCount: 4 }] },
      interview: { score: 10, total: 25, weakTopics: ["indexes"], feedback: ["Explain trade-offs"] },
    });
    expect(r.score).toBe(16);
    expect(r.total).toBe(38);
    expect(r.marksLost.find((m) => m.topic === "sql")?.lost).toBe(2);
    expect(r.weakTopics).toContain("indexes");
    expect(r.percent).toBe(42);
  });
});
