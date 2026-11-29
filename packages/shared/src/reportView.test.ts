import { describe, expect, it } from "vitest";
import { interviewRubric, nextPractice } from "./reportView";

const groups = { technical: 72, problemSolving: 55.5, project: 80, communication: 90, behavioural: null };

describe("interviewRubric", () => {
  it("maps the measured interview groups and the readiness score onto the four report rows", () => {
    const rows = interviewRubric(groups, 68.4, { technical: "Solid fundamentals.", communication: "Clear and structured." });
    expect(rows.map((r) => r.key)).toEqual(["technicalDepth", "problemSolving", "communication", "roleReadiness"]);
    expect(rows.map((r) => r.score)).toEqual([72, 55.5, 90, 68.4]);
    expect(rows[0].summary).toBe("Solid fundamentals.");
    expect(rows[2].summary).toBe("Clear and structured.");
  });

  it("never invents a score: a group without evidence stays null and says so", () => {
    const rows = interviewRubric({ technical: null, problemSolving: null, project: null, communication: null, behavioural: null }, null);
    expect(rows.every((r) => r.score === null)).toBe(true);
    expect(rows.every((r) => /not enough/i.test(r.summary))).toBe(true);
  });

  it("copes with no interview at all (skipped or too thin) and still reports readiness when it exists", () => {
    const rows = interviewRubric(null, 61);
    expect(rows.map((r) => r.score)).toEqual([null, null, null, 61]);
  });

  it("falls back to a plain band label when there is no written feedback", () => {
    const rows = interviewRubric(groups, 40);
    expect(rows[0].summary).toBe("Solid");
    expect(rows[1].summary).toBe("Developing");
    expect(rows[2].summary).toBe("Strong");
    expect(rows[3].summary).toBe("Needs work");
  });
});

describe("nextPractice", () => {
  it("merges missed concepts, weak aptitude topics and weak coding skills without duplicates, in that order", () => {
    const out = nextPractice({ missedConcepts: ["Operational transforms", " caching "], aptitudeWeakTopics: ["Caching", "Percentages"], codingWeakTags: ["Graphs", "operational transforms"] });
    expect(out).toEqual(["Operational transforms", "caching", "Percentages", "Graphs"]);
  });

  it("caps the list at 8 and drops blanks", () => {
    const many = Array.from({ length: 12 }, (_, i) => `Topic ${i}`);
    const out = nextPractice({ missedConcepts: ["", "   ", ...many], aptitudeWeakTopics: [], codingWeakTags: [] });
    expect(out).toHaveLength(8);
    expect(out[0]).toBe("Topic 0");
  });
});
