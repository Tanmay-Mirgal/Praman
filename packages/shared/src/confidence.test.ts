import { describe, expect, it } from "vitest";
import { CI_PATH, TEST_PATH, coherenceFlags, computeConfidence } from "./confidence";

const now = new Date("2026-06-01T00:00:00Z");
const days = (n: number) => new Date(now.getTime() - n * 86400000);

describe("coherence flags", () => {
  it("flags a single code dump", () => {
    const f = coherenceFlags({ commitDates: [days(1)], fileCount: 20, commitCount: 1 });
    expect(f.map((x) => x.code)).toEqual(["single_dump"]);
  });

  it("flags bursts but not steady work", () => {
    const burst = [days(10), new Date(days(10).getTime() + 3600000), new Date(days(10).getTime() + 7200000), new Date(days(10).getTime() + 9000000), days(40)];
    expect(coherenceFlags({ commitDates: burst, fileCount: 5, commitCount: 5 }).some((x) => x.code === "burst")).toBe(true);
    const steady = [days(60), days(45), days(30), days(15), days(2)];
    expect(coherenceFlags({ commitDates: steady, fileCount: 5, commitCount: 5 })).toEqual([]);
  });

  it("does not crash on missing dates", () => {
    expect(coherenceFlags({ commitDates: [undefined, undefined], fileCount: 3, commitCount: 2 })).toEqual([]);
  });
});

describe("confidence", () => {
  const strong = { authoredCommits: 30, evidenceFiles: 9, repoCount: 3, lastCommitAt: days(5), hasTests: true, hasCI: true, flags: [], now };

  it("scores strong evidence high and lists every factor", () => {
    const c = computeConfidence(strong);
    expect(c.score).toBeGreaterThan(0.9);
    expect(c.factors).toHaveLength(6);
    expect(c.factors.reduce((s, f) => s + f.weight, 0)).toBeCloseTo(1);
  });

  it("flags only reduce confidence, they never zero it out", () => {
    const flagged = computeConfidence({ ...strong, flags: coherenceFlags({ commitDates: [days(1)], fileCount: 20, commitCount: 1 }) });
    expect(flagged.score).toBeLessThan(computeConfidence(strong).score);
    expect(flagged.score).toBeGreaterThan(0.5);
  });

  it("old, thin evidence scores low", () => {
    const c = computeConfidence({ authoredCommits: 1, evidenceFiles: 1, repoCount: 1, lastCommitAt: days(500), hasTests: false, hasCI: false, flags: [], now });
    expect(c.score).toBeLessThan(0.35);
  });

  it("recognises test and CI paths", () => {
    expect(TEST_PATH.test("src/foo.test.ts")).toBe(true);
    expect(TEST_PATH.test("tests/a.py")).toBe(true);
    expect(TEST_PATH.test("src/index.ts")).toBe(false);
    expect(CI_PATH.test(".github/workflows/ci.yml")).toBe(true);
  });
});
