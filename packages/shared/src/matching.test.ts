import { describe, expect, it } from "vitest";
import { compareMatches, driveTab, matchDrive, MATCH_THRESHOLDS, qualifierSkills, type MatchInput } from "./matching";
import type { SkillTier } from "./skillTiers";

const held = (o: Record<string, SkillTier>) => Object.entries(o).map(([name, tier]) => ({ name, tier }));
const input = (mustHave: string[], have: Record<string, SkillTier>, over: Partial<MatchInput> = {}): MatchInput => ({ mustHave, goodToHave: [], held: held(have), academics: "met", ...over });

describe("weighted drive match", () => {
  it("all must-haves verified is 100 and auto-shortlisted", () => {
    const r = matchDrive(input(["React", "SQL"], { React: "verified", SQL: "verified" }));
    expect(r).toMatchObject({ score: 100, bucket: "auto_shortlisted", missingMustHaves: [], unverifiedMustHaves: [] });
    expect(MATCH_THRESHOLDS).toEqual({ auto: 80, borderline: 60 });
  });

  it("two verified and one project-backed of three is 90", () => {
    const r = matchDrive(input(["A1", "B2", "C3"], { A1: "verified", B2: "verified", C3: "project_backed" }));
    expect(r.score).toBe(90);
    expect(r.bucket).toBe("auto_shortlisted");
    expect(r.unverifiedMustHaves).toEqual(["C3"]);
  });

  it("one verified, one claimed and one missing of three is 41.7 and below threshold", () => {
    const r = matchDrive(input(["React", "SQL", "Git"], { React: "verified", SQL: "claimed" }));
    expect(r.score).toBe(41.7);
    expect(r.bucket).toBe("below_threshold");
    expect(r.missingMustHaves).toEqual(["Git"]);
    expect(r.mustHave).toEqual([{ skill: "React", tier: "verified" }, { skill: "SQL", tier: "claimed" }, { skill: "Git", tier: null }]);
  });

  it("62.5 is borderline", () => {
    const r = matchDrive(input(["A1", "B2", "C3", "D4"], { A1: "verified", B2: "verified", C3: "claimed", D4: "claimed" }));
    expect(r.score).toBe(62.5);
    expect(r.bucket).toBe("borderline");
  });

  it("exactly 60 counts as borderline", () => {
    const r = matchDrive(input(["A1", "B2", "C3", "D4", "E5"], { A1: "verified", B2: "verified", C3: "verified" }));
    expect(r.score).toBe(60);
    expect(r.bucket).toBe("borderline");
  });

  it("80 with a missing must-have is borderline, never auto-shortlisted", () => {
    const r = matchDrive(input(["A1", "B2", "C3", "D4", "E5"], { A1: "verified", B2: "verified", C3: "verified", D4: "verified" }));
    expect(r.score).toBe(80);
    expect(r.missingMustHaves).toEqual(["E5"]);
    expect(r.bucket).toBe("borderline");
  });

  it("academics not met is below threshold whatever the score; needs confirmation keeps the bucket and is echoed", () => {
    expect(matchDrive(input(["React"], { React: "verified" }, { academics: "not_met" })).bucket).toBe("below_threshold");
    const r = matchDrive(input(["React"], { React: "verified" }, { academics: "needs_confirmation" }));
    expect(r.bucket).toBe("auto_shortlisted");
    expect(r.academics).toBe("needs_confirmation");
    expect(r.reasons.join(" ")).toMatch(/confirm/i);
  });

  it("a drive with no must-haves scores 100 and says so", () => {
    const r = matchDrive(input([], {}));
    expect(r.score).toBe(100);
    expect(r.reasons).toContain("No must-have skills set");
  });

  it("good-to-have skills never change the score or bucket, only goodScore", () => {
    const base = matchDrive(input(["React"], { React: "claimed" }));
    const withGood = matchDrive(input(["React"], { React: "claimed", Docker: "verified" }, { goodToHave: ["Docker", "AWS"] }));
    expect(withGood.score).toBe(base.score);
    expect(withGood.bucket).toBe(base.bucket);
    expect(withGood.goodScore).toBe(50);
    expect(withGood.goodToHave).toEqual([{ skill: "Docker", tier: "verified" }, { skill: "AWS", tier: null }]);
  });

  it("matches skills through aliases", () => {
    expect(matchDrive(input(["NodeJS"], { "Node.js": "verified" })).score).toBe(100);
  });

  it("orders by score, then good-to-have score, then verified count", () => {
    const hi = matchDrive(input(["A1"], { A1: "verified" }));
    const lo = matchDrive(input(["A1"], { A1: "claimed" }));
    expect(compareMatches(hi, lo)).toBeLessThan(0);
    const a = matchDrive(input(["A1"], { A1: "verified", B2: "verified" }, { goodToHave: ["B2"] }));
    const b = matchDrive(input(["A1"], { A1: "verified" }, { goodToHave: ["B2"] }));
    expect(compareMatches(a, b)).toBeLessThan(0);
  });
});

describe("qualifier and tabs", () => {
  it("offers the 1-2 unverified must-haves in the drive's order", () => {
    expect(qualifierSkills(input(["React", "Node.js", "SQL"], { React: "verified", "Node.js": "claimed" }))).toEqual(["Node.js", "SQL"]);
  });
  it("offers nothing for three or more gaps, for none, or when academics fail", () => {
    expect(qualifierSkills(input(["A1", "B2", "C3"], { A1: "claimed" }))).toBeNull();
    expect(qualifierSkills(input(["A1"], { A1: "verified" }))).toBeNull();
    expect(qualifierSkills(input(["A1"], {}, { academics: "not_met" }))).toBeNull();
  });
  it("puts a borderline-or-better drive under ready, a closeable gap under almost, and the rest under all", () => {
    expect(driveTab(input(["A1", "B2"], { A1: "verified", B2: "verified" })).tab).toBe("ready");
    const almost = driveTab(input(["React", "Node.js", "SQL"], { React: "verified" }));
    expect(almost).toEqual({ tab: "almost", qualifier: ["Node.js", "SQL"] });
    expect(driveTab(input(["A1", "B2", "C3", "D4"], { A1: "verified" })).tab).toBe("all");
    expect(driveTab(input(["A1"], {}, { academics: "not_met" })).tab).toBe("all");
  });
  it("a ready drive still offers the optional qualifier for its last unverified must-have", () => {
    const r = driveTab(input(["A1", "B2", "C3"], { A1: "verified", B2: "verified", C3: "project_backed" }));
    expect(r).toEqual({ tab: "ready", qualifier: ["C3"] });
  });
});
