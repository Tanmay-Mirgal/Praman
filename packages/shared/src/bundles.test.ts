import { describe, expect, it } from "vitest";
import { BUNDLE_TEST, bundleMinutes, bundlesForRole, gradeAssessment, nextBundle, QUALIFIER_TEST, SKILL_BUNDLES } from "./bundles";
import { roleSkills } from "./roadmap";
import { SKILL_CATALOG, normSkill } from "./skills";
import type { SkillTier } from "./skillTiers";

const ans = (skill: string, results: boolean[]) => results.map((correct) => ({ skill, correct }));

describe("skill bundles", () => {
  it("every bundle has 4 to 6 distinct catalog skills", () => {
    const labels = new Set(SKILL_CATALOG.map((s) => s.label));
    for (const b of SKILL_BUNDLES) {
      expect(b.skills.length).toBeGreaterThanOrEqual(4);
      expect(b.skills.length).toBeLessThanOrEqual(6);
      expect(new Set(b.skills).size).toBe(b.skills.length);
      for (const s of b.skills) expect(labels.has(s), `${b.id}: ${s}`).toBe(true);
    }
    expect(new Set(SKILL_BUNDLES.map((b) => b.id)).size).toBe(SKILL_BUNDLES.length);
  });

  it("offers bundles that fit the role, and Programming Foundations when nothing else does", () => {
    expect(bundlesForRole("Frontend Developer").map((b) => b.id)).toContain("frontend");
    expect(bundlesForRole("Full-Stack Developer").map((b) => b.id)).toEqual(expect.arrayContaining(["frontend", "backend", "databases"]));
    expect(bundlesForRole("Data Analyst").map((b) => b.id)).toContain("data");
    expect(bundlesForRole("Astronaut").map((b) => b.id)).toEqual(["foundations"]);
  });

  it("picks the bundle that verifies the most unverified core skills, and null when none is left", () => {
    const tiers = new Map<string, SkillTier>();
    expect(nextBundle("Frontend Developer", tiers)?.id).toBe("frontend");
    for (const s of SKILL_BUNDLES.find((b) => b.id === "frontend")!.skills) tiers.set(normSkill(s), "verified");
    const next = nextBundle("Frontend Developer", tiers);
    expect(next?.id).not.toBe("frontend");
    for (const s of roleSkills("Frontend Developer")) tiers.set(normSkill(s), "verified");
    expect(nextBundle("Frontend Developer", tiers)).toBeNull();
  });

  it("sizes the time from the number of skills", () => {
    expect(bundleMinutes(4)).toBe(15);
    expect(bundleMinutes(5)).toBe(16);
    expect(bundleMinutes(6)).toBe(20);
  });

  it("every role exposes between 6 and 9 core skills", () => {
    for (const role of ["Backend Developer", "Frontend Developer", "Full-Stack Developer", "Data Analyst", "Data Scientist", "Java Developer", "Software Engineer", "Something Else"]) {
      const n = roleSkills(role).length;
      expect(n, role).toBeGreaterThanOrEqual(6);
      expect(n, role).toBeLessThanOrEqual(9);
    }
  });
});

describe("grading", () => {
  it("states the agreed rules", () => {
    expect(BUNDLE_TEST).toMatchObject({ questionsPerSkill: 4, skillPassCorrect: 3, overallMinPercent: 60 });
    expect(QUALIFIER_TEST).toMatchObject({ questionsPerSkill: 5, skillPassCorrect: 4, minutes: 10, maxSkills: 2 });
  });

  it("a bundle skill passes at 3 of 4 only when the whole bundle scored at least 60%", () => {
    const good = gradeAssessment("bundle", [...ans("React", [true, true, true, false]), ...ans("CSS", [true, true, true, true]), ...ans("HTML", [true, false, true, false])], ["React", "CSS", "HTML"]);
    expect(good.percent).toBe(75);
    expect(good.passedSkills).toEqual(["React", "CSS"]);
    expect(good.passed).toBe(true);
    expect(good.perSkill.find((s) => s.skill === "HTML")).toMatchObject({ correct: 2, total: 4, passed: false });
  });

  it("one lucky perfect skill in an otherwise wrong bundle verifies nothing", () => {
    const g = gradeAssessment("bundle", [...ans("React", [true, true, true, true]), ...ans("CSS", [false, false, false, false]), ...ans("HTML", [false, false, false, false]), ...ans("Git", [false, false, false, false])], ["React", "CSS", "HTML", "Git"]);
    expect(g.percent).toBe(25);
    expect(g.passedSkills).toEqual([]);
    expect(g.passed).toBe(false);
  });

  it("a qualifier skill passes at 4 of 5, not 3, with no overall rule, and passes only when every skill passes", () => {
    const both = gradeAssessment("qualifier", [...ans("Redis", [true, true, true, true, false]), ...ans("Docker", [true, true, true, true, true])], ["Redis", "Docker"]);
    expect(both.passedSkills).toEqual(["Redis", "Docker"]);
    expect(both.passed).toBe(true);
    const one = gradeAssessment("qualifier", [...ans("Redis", [true, true, true, false, false]), ...ans("Docker", [true, true, true, true, true])], ["Redis", "Docker"]);
    expect(one.passedSkills).toEqual(["Docker"]);
    expect(one.passed).toBe(false);
  });

  it("throws on an answer for a skill that is not in the paper", () => {
    expect(() => gradeAssessment("bundle", ans("Rust", [true]), ["React"])).toThrow(/not in the paper/);
  });

  it("matches skills through their aliases", () => {
    const g = gradeAssessment("qualifier", ans("NodeJS", [true, true, true, true, true]), ["Node.js"]);
    expect(g.passedSkills).toEqual(["Node.js"]);
  });
});
