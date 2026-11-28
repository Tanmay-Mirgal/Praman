import { describe, expect, it } from "vitest";
import { canAdvance, computeMetrics, ctcStats, nextStages, reached, type MetricsApplication } from "./pipeline";

const d = (day: number) => new Date(Date.UTC(2026, 0, day));
const app = (userId: string, steps: Array<[string, number]>, feedbackCount = 0): MetricsApplication => ({
  userId,
  feedbackCount,
  history: steps.map(([stage, day]) => ({ stage: stage as never, at: d(day) })),
});

describe("pipeline stages", () => {
  it("only allows forward moves and exits", () => {
    expect(canAdvance("applied", "shortlisted")).toBe(true);
    expect(canAdvance("applied", "offered")).toBe(false); // cannot skip interview
    expect(canAdvance("interviewed", "offered")).toBe(true);
    expect(canAdvance("offered", "joined")).toBe(true);
    expect(nextStages("joined")).toEqual([]);
    expect(canAdvance("rejected", "applied")).toBe(false);
  });

  it("reached() treats later stages as having passed earlier ones", () => {
    const h = app("a", [["applied", 1], ["shortlisted", 2], ["interviewed", 3]]).history;
    expect(reached(h, "shortlisted")).toBe(true);
    expect(reached(h, "offered")).toBe(false);
  });
});

describe("placement metrics", () => {
  const students = [
    { id: "1", verifiedSkillIds: ["a", "b"], requiredSkillIds: ["a", "b", "c", "d"] },
    { id: "2", verifiedSkillIds: [], requiredSkillIds: ["a", "b"] },
    { id: "3", verifiedSkillIds: ["a"], requiredSkillIds: null },
    { id: "4", verifiedSkillIds: [], requiredSkillIds: null },
  ];
  const apps = [
    app("1", [["applied", 1], ["shortlisted", 3], ["interviewed", 5], ["offered", 8]], 2),
    app("2", [["applied", 1], ["shortlisted", 2]], 1),
    app("3", [["applied", 1], ["rejected", 2]]),
  ];

  it("computes the six PS metrics", () => {
    const m = computeMetrics(students, apps);
    expect(m.placementRate).toBe(0.25); // 1 of 4
    expect(m.verifiedSkillCoverage).toBe(0.5); // students 1 and 3
    expect(m.gapClosureRate).toBeCloseTo(2 / 6); // verified 2 of 6 required skills
    expect(m.shortlistToOfferRatio).toBe(0.5); // 1 offer / 2 shortlisted
    expect(m.avgTimeToShortlistDays).toBeCloseTo(1.5); // (2 + 1) / 2
    expect(m.recruiterEngagement).toBe(1.5); // 3 feedback / 2 shortlisted
  });

  it("returns nulls instead of dividing by zero", () => {
    const m = computeMetrics([], []);
    expect(m.placementRate).toBeNull();
    expect(m.shortlistToOfferRatio).toBeNull();
    expect(m.avgTimeToShortlistDays).toBeNull();
    expect(m.gapClosureRate).toBeNull();
  });

  it("ctcStats handles odd, even and empty lists", () => {
    expect(ctcStats([4, 10, 6])).toEqual({ mean: 20 / 3, median: 6, max: 10 });
    expect(ctcStats([4, 6]).median).toBe(5);
    expect(ctcStats([])).toEqual({ mean: null, median: null, max: null });
  });
});
