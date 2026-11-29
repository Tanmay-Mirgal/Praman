import { describe, expect, it } from "vitest";
import { alignDemand, demandTrend, weekOf } from "./demand";

describe("alignDemand", () => {
  const demand = { total: 4, skills: [{ skill: "SQL", drives: 4 }, { skill: "Docker", drives: 2 }, { skill: "Go", drives: 1 }] };
  it("ranks by drives and sets gap to demand share minus the cohort's verified share", () => {
    const r = alignDemand(demand, [{ skill: "SQL", verified: 5, students: 10 }, { skill: "Docker", verified: 0, students: 10 }]);
    expect(r[0]).toEqual({ skill: "SQL", demandRank: 1, drives: 4, demandPct: 100, verifiedPct: 50, gap: 50 });
    expect(r[1]).toMatchObject({ skill: "Docker", demandRank: 2, demandPct: 50, verifiedPct: 0, gap: 50 });
  });
  it("a skill with no cohort data has no verified share and is never NaN", () => {
    const r = alignDemand(demand, []);
    expect(r[2]).toMatchObject({ skill: "Go", verifiedPct: null, gap: null });
    expect(alignDemand({ total: 0, skills: [] }, [])).toEqual([]);
  });
});

describe("demandTrend", () => {
  const snap = (week: string, total: number, counts: Record<string, number>) => ({ week, total, counts });
  it("is flat with one snapshot", () => {
    expect(demandTrend([snap("2026-W45", 4, { SQL: 4 })], "SQL")).toEqual({ delta: 0, direction: "flat", points: 1 });
  });
  it("compares demand share of the newest and oldest snapshot", () => {
    const s = [snap("2026-W48", 10, { SQL: 8 }), snap("2026-W45", 10, { SQL: 2 })]; // order must not matter
    expect(demandTrend(s, "SQL")).toEqual({ delta: 60, direction: "up", points: 2 });
    expect(demandTrend([snap("2026-W45", 10, { Go: 5 }), snap("2026-W48", 10, { Go: 1 })], "Go")).toMatchObject({ delta: -40, direction: "down" });
    expect(demandTrend([snap("2026-W45", 100, { Go: 50 }), snap("2026-W48", 100, { Go: 52 })], "Go").direction).toBe("flat");
  });
  it("a snapshot with no drives counts as zero share", () => {
    expect(demandTrend([snap("2026-W45", 0, {}), snap("2026-W48", 2, { SQL: 2 })], "SQL").delta).toBe(100);
  });
});

describe("weekOf", () => {
  it("gives the ISO week key", () => {
    expect(weekOf(new Date("2026-11-30T10:00:00Z"))).toBe("2026-W49");
    expect(weekOf(new Date("2026-01-01T00:00:00Z"))).toBe("2026-W01");
    expect(weekOf(new Date("2027-01-01T00:00:00Z"))).toBe("2026-W53");
  });
});
