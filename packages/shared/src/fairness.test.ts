import { describe, expect, it } from "vitest";
import { groupStats, simulate, type CohortStudent } from "./fairness";
import type { RuleSetDefinition } from "./rules";

const rep = (group: string, n: number, selected: number) =>
  Array.from({ length: n }, (_, i) => ({ group, selected: i < selected }));

describe("fairness", () => {
  it("impact ratio = group rate / highest group rate", () => {
    const stats = groupStats([...rep("A", 20, 10), ...rep("B", 20, 5)]);
    const a = stats.find((s) => s.group === "A")!;
    const b = stats.find((s) => s.group === "B")!;
    expect(a.rate).toBe(0.5);
    expect(a.impactRatio).toBe(1);
    expect(b.rate).toBe(0.25);
    expect(b.impactRatio).toBeCloseTo(0.5);
  });

  it("flags only ratios strictly below 0.8", () => {
    const stats = groupStats([...rep("A", 10, 10), ...rep("B", 10, 8), ...rep("C", 10, 7)]);
    expect(stats.find((s) => s.group === "B")!.flagged).toBe(false); // exactly 0.8
    expect(stats.find((s) => s.group === "C")!.flagged).toBe(true); // 0.7
    expect(stats.find((s) => s.group === "A")!.flagged).toBe(false);
  });

  it("warns for groups smaller than 10", () => {
    const stats = groupStats([...rep("big", 12, 6), ...rep("tiny", 9, 3)]);
    expect(stats.find((s) => s.group === "tiny")!.warning).toBe("small group (n<10), unreliable");
    expect(stats.find((s) => s.group === "big")!.warning).toBeUndefined();
  });

  it("handles nobody selected without dividing by zero", () => {
    const stats = groupStats([...rep("A", 10, 0), ...rep("B", 10, 0)]);
    expect(stats.every((s) => s.impactRatio === null && !s.flagged)).toBe(true);
  });

  it("simulate lists flips in both directions and does not mutate inputs", () => {
    const current: RuleSetDefinition = { rules: [{ id: "r1", type: "min_cgpa", value: 7, label: "CGPA >= 7" }] };
    const draft: RuleSetDefinition = { rules: [{ id: "r1", type: "min_cgpa", value: 8, label: "CGPA >= 8" }] };
    const cohort: CohortStudent[] = [
      { id: "1", name: "a", cgpa: 7.5, gender: "f", branch: "CSE", verifiedSkillIds: [] },
      { id: "2", name: "b", cgpa: 9, gender: "m", branch: "CSE", verifiedSkillIds: [] },
      { id: "3", name: "c", cgpa: 6, gender: "m", branch: "IT", verifiedSkillIds: [] },
    ];
    const copy = JSON.stringify(cohort);
    const r = simulate(cohort, current, draft);
    expect(r.current.eligible).toBe(2);
    expect(r.draft.eligible).toBe(1);
    expect(r.flips).toEqual([{ id: "1", name: "a", from: true, to: false, direction: "lost" }]);
    expect(r.fairness.gender.find((g) => g.group === "f")!.selected).toBe(0);
    expect(JSON.stringify(cohort)).toBe(copy);
    const gained = simulate(cohort, draft, current);
    expect(gained.flips[0].direction).toBe("gained");
  });
});
