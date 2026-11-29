import { describe, expect, it } from "vitest";
import { INTERVIEW_SIGNAL, interviewSkillSignals, type SignalCategory } from "./interviewSignals";
import { skillEvidence, skillTier, type TierInput } from "./skillTiers";

const cat = (category: string, score: number | null, quotes: string[], insufficientEvidence = false): SignalCategory => ({ category, score, insufficientEvidence, evidence: quotes.map((quote) => ({ quote })) });
const Q1 = "I used Redis to cache the session lookups in my capstone";
const Q2 = "we invalidated the Redis keys whenever a profile changed";

describe("interviewSkillSignals", () => {
  it("needs a score of 7+ and two different verified quotes that mention the skill", () => {
    expect(INTERVIEW_SIGNAL).toEqual({ minScore: 7, minQuotes: 2 });
    const out = interviewSkillSignals([cat("technicalKnowledge", 8, [Q1]), cat("practicalEngineering", 7, [Q2])], ["Redis", "SQL"]);
    expect(out).toEqual([{ skill: "Redis", quotes: 2, tier: "project_backed" }]);
  });
  it("a high score with no quotes, or a low score with quotes, gives nothing", () => {
    expect(interviewSkillSignals([cat("technicalKnowledge", 9, [])], ["Redis"])).toEqual([]);
    expect(interviewSkillSignals([cat("technicalKnowledge", 6, [Q1, Q2])], ["Redis"])).toEqual([]);
    expect(interviewSkillSignals([cat("technicalKnowledge", null, [Q1, Q2], true)], ["Redis"])).toEqual([]);
  });
  it("one quote, or the same quote repeated in several categories, counts once", () => {
    expect(interviewSkillSignals([cat("technicalKnowledge", 9, [Q1])], ["Redis"])).toEqual([]);
    expect(interviewSkillSignals([cat("technicalKnowledge", 9, [Q1]), cat("practicalEngineering", 9, [Q1.toUpperCase()])], ["Redis"])).toEqual([]);
  });
  it("only technical categories count, not communication or behavioural", () => {
    expect(interviewSkillSignals([cat("communicationClarity", 10, [Q1, Q2]), cat("behavioural", 10, [Q1, Q2])], ["Redis"])).toEqual([]);
  });
  it("matches whole words only and only skills on the profile", () => {
    const js = [cat("technicalKnowledge", 9, ["I wrote the whole thing in JavaScript", "JavaScript closures confused me at first"])];
    expect(interviewSkillSignals(js, ["Java"])).toEqual([]);
    expect(interviewSkillSignals(js, ["JavaScript"])).toHaveLength(1);
    expect(interviewSkillSignals(js, ["Haskell"])).toEqual([]);
    const dots = [cat("projectUnderstanding", 8, ["The API ran on Node.js behind nginx", "I profiled the Node.js event loop"])];
    expect(interviewSkillSignals(dots, ["Node.js"])).toHaveLength(1);
  });
  it("handles an empty evaluation", () => {
    expect(interviewSkillSignals([], ["Redis"])).toEqual([]);
  });
});

describe("mock interview evidence", () => {
  const input = (over: Partial<TierInput> = {}): TierInput => ({ confirmations: [], skillTests: [], assessments: [], mock: [], githubProjects: [], ...over });
  it("is project-backed and never verified", () => {
    const ev = skillEvidence("Redis", input({ interviewSignals: [{ id: "s1:redis", skill: "Redis", quotes: 2, at: new Date().toISOString() }] }));
    expect(ev[0]).toMatchObject({ source: "mock_interview", tier: "project_backed" });
    expect(skillTier(ev)).toBe("project_backed");
  });
  it("inputs without interviewSignals still work", () => {
    expect(skillEvidence("Redis", input())).toEqual([]);
  });
});
