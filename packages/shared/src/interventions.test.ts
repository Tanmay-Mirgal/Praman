import { describe, expect, it } from "vitest";
import { measureGain, MIN_INTERVENTION_GROUP, recommendInterventions } from "./interventions";

const gap = (skill: string, g: number, drives: number, n: number) => ({ skill, gap: g, upcomingDrives: drives, unproven: Array.from({ length: n }, (_, i) => `${skill}-${i}`) });

describe("recommendInterventions", () => {
  it("sorts by gap times the drives that ask for the skill", () => {
    const r = recommendInterventions([gap("SQL", 40, 2, 5), gap("Docker", 30, 5, 5), gap("Go", 90, 1, 5)]);
    expect(r.map((x) => [x.skill, x.priority])).toEqual([["Docker", 150], ["Go", 90], ["SQL", 80]]);
  });
  it("skips skills with no gap and groups too small to run a session for", () => {
    expect(MIN_INTERVENTION_GROUP).toBe(2);
    const r = recommendInterventions([gap("SQL", 0, 3, 5), gap("Git", -10, 3, 5), gap("Go", 50, 3, 1), gap("Rust", 50, 3, 2)]);
    expect(r.map((x) => x.skill)).toEqual(["Rust"]);
  });
  it("lists the unproven students and says why, and honours the limit", () => {
    const r = recommendInterventions([gap("SQL", 40, 2, 3), gap("Go", 30, 2, 3), gap("Git", 20, 2, 3)], 2);
    expect(r).toHaveLength(2);
    expect(r[0].students).toEqual(["SQL-0", "SQL-1", "SQL-2"]);
    expect(r[0].reason).toContain("2 drives");
    expect(r[0].reason).toContain("3 students");
  });
  it("no gaps gives no recommendations", () => {
    expect(recommendInterventions([])).toEqual([]);
  });
});

describe("measureGain", () => {
  const base = { verifiedIds: ["a"], applied: 10, shortlisted: 2 };
  it("counts only students verified after the baseline", () => {
    expect(measureGain(base, { verifiedIds: ["a", "b", "c"], applied: 10, shortlisted: 2 }).verifiedLift).toBe(2);
    expect(measureGain(base, { verifiedIds: ["a"], applied: 10, shortlisted: 2 }).verifiedLift).toBe(0);
    expect(measureGain(base, { verifiedIds: [], applied: 10, shortlisted: 2 }).verifiedLift).toBe(0); // someone's proof lapsing is not a negative lift
  });
  it("reports the change in shortlist rate in points", () => {
    expect(measureGain(base, { verifiedIds: ["a"], applied: 10, shortlisted: 5 }).shortlistRateDelta).toBe(30);
    expect(measureGain(base, { verifiedIds: ["a"], applied: 4, shortlisted: 0 }).shortlistRateDelta).toBe(-20);
  });
  it("shortlist delta is null when either side has no applications", () => {
    expect(measureGain({ ...base, applied: 0, shortlisted: 0 }, { verifiedIds: [], applied: 5, shortlisted: 1 }).shortlistRateDelta).toBeNull();
    expect(measureGain(base, { verifiedIds: [], applied: 0, shortlisted: 0 }).shortlistRateDelta).toBeNull();
  });
});
