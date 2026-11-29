import { describe, expect, it } from "vitest";
import { skillStatus, type AssessmentResult, type StatusInput } from "./skills";
import { legacyTier, skillEvidence, skillTier, TIER_LABEL, TIER_WEIGHT, type TierInput } from "./skillTiers";

const empty = (): TierInput => ({ confirmations: [], skillTests: [], assessments: [], mock: [], githubProjects: [] });

describe("skill tiers", () => {
  it("a skill with no evidence is claimed", () => {
    expect(skillTier(skillEvidence("React", empty()))).toBe("claimed");
  });

  it("an officer confirmation gives verified evidence", () => {
    const ev = skillEvidence("react", { ...empty(), confirmations: [{ skill: "React", at: "2026-02-01T00:00:00Z", note: "Reviewed the repo" }] });
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ source: "officer_confirmation", tier: "verified", verifiedAt: "2026-02-01T00:00:00Z" });
    expect(ev[0].label).toContain("Reviewed the repo");
    expect(skillTier(ev)).toBe("verified");
  });

  it("a passed skill test gives verified evidence with its attempt id and score", () => {
    const ev = skillEvidence("SQL", { ...empty(), skillTests: [{ id: "t1", skill: "SQL", percent: 90, at: "2026-03-01T00:00:00Z" }] });
    expect(ev[0]).toMatchObject({ source: "skill_test", refId: "t1", score: 90, tier: "verified" });
  });

  it("a passed bundle or qualifier containing the skill gives verified evidence, and other skills do not", () => {
    const input: TierInput = { ...empty(), assessments: [
      { id: "b1", kind: "bundle", passedSkills: ["Node.js", "Express"], percent: 75, at: "2026-04-01T00:00:00Z" },
      { id: "q1", kind: "qualifier", passedSkills: ["Redis"], percent: 80, at: "2026-04-02T00:00:00Z" },
    ] };
    expect(skillEvidence("Express", input)[0]).toMatchObject({ source: "bundle_assessment", refId: "b1", score: 75, tier: "verified" });
    expect(skillEvidence("Redis", input)[0]).toMatchObject({ source: "drive_qualifier", refId: "q1", tier: "verified" });
    expect(skillEvidence("MongoDB", input)).toEqual([]);
  });

  it("a mock assessment counts only when it meets the verification rubric", () => {
    const ok: AssessmentResult = { topic: "Python", correct: 8, total: 10, attemptNo: 2 };
    const thin: AssessmentResult = { topic: "Java", correct: 3, total: 3, attemptNo: 1 };
    const low: AssessmentResult = { topic: "Git", correct: 5, total: 10, attemptNo: 1 };
    const input = { ...empty(), mock: [ok, thin, low] };
    expect(skillEvidence("Python", input)[0]).toMatchObject({ source: "mock_assessment", tier: "verified", score: 80 });
    expect(skillEvidence("Java", input)).toEqual([]);
    expect(skillEvidence("Git", input)).toEqual([]);
  });

  it("a GitHub project that lists the skill and whose repo analysis detected it gives project_backed", () => {
    const gh = { id: "p1", title: "Workspace", repoFullName: "me/workspace", skills: ["React"], detectedSkills: ["React", "TypeScript"] };
    const ev = skillEvidence("react", { ...empty(), githubProjects: [gh] });
    expect(ev[0]).toMatchObject({ source: "github_project", refId: "p1", tier: "project_backed", score: null, verifiedAt: null });
    expect(ev[0].label).toContain("me/workspace");
    expect(skillTier(ev)).toBe("project_backed");
  });

  it("a project that lists the skill but whose repo analysis did not detect it stays claimed", () => {
    const gh = { id: "p1", title: "Workspace", repoFullName: "me/workspace", skills: ["Redis"], detectedSkills: ["React"] };
    expect(skillTier(skillEvidence("Redis", { ...empty(), githubProjects: [gh] }))).toBe("claimed");
  });

  it("verified outranks project_backed", () => {
    const input: TierInput = { ...empty(), githubProjects: [{ id: "p", title: "x", repoFullName: "me/x", skills: ["SQL"], detectedSkills: ["SQL"] }], skillTests: [{ id: "t", skill: "SQL", percent: 85, at: "2026-01-01T00:00:00Z" }] };
    expect(skillTier(skillEvidence("SQL", input))).toBe("verified");
  });

  it("evidence is sorted newest first, with undated evidence last, and never repeats a source and ref", () => {
    const input: TierInput = { ...empty(), skillTests: [
      { id: "old", skill: "Git", percent: 80, at: "2026-01-01T00:00:00Z" },
      { id: "new", skill: "Git", percent: 90, at: "2026-06-01T00:00:00Z" },
      { id: "new", skill: "git", percent: 90, at: "2026-06-01T00:00:00Z" },
    ], githubProjects: [{ id: "p", title: "x", repoFullName: "me/x", skills: ["Git"], detectedSkills: ["Git"] }] };
    expect(skillEvidence("Git", input).map((e) => e.refId)).toEqual(["new", "old", "p"]);
  });

  it("legacy statuses map cleanly: verified stays verified, everything else is claimed", () => {
    expect(legacyTier("verified")).toBe("verified");
    expect(legacyTier("evidence_linked")).toBe("claimed");
    expect(legacyTier("self_declared")).toBe("claimed");
  });

  it("has labels and the agreed match weights", () => {
    expect(TIER_LABEL).toEqual({ claimed: "Claimed", project_backed: "Project-backed", verified: "Verified" });
    expect(TIER_WEIGHT).toEqual({ verified: 1, project_backed: 0.7, claimed: 0.25 });
  });

  it("agrees with skillStatus on what is verified, for 300 random profiles", () => {
    let seed = 7;
    const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
    const pick = <T,>(a: T[]): T => a[Math.floor(rnd() * a.length)];
    const names = ["React", "SQL", "Python", "Git", "Node.js", "Docker"];
    for (let i = 0; i < 300; i++) {
      const assessments: AssessmentResult[] = Array.from({ length: Math.floor(rnd() * 4) }, (_, k) => ({
        topic: pick(names), correct: Math.floor(rnd() * 11), total: pick([0, 3, 5, 10]), attemptNo: k + 1, ...(rnd() < 0.3 ? { source: "skilltest" as const } : {}),
      }));
      const input: StatusInput = {
        projects: Array.from({ length: Math.floor(rnd() * 3) }, () => ({ title: "p", skills: [pick(names)] })),
        achievements: [],
        assessments,
        confirmations: rnd() < 0.3 ? [{ skill: pick(names) }] : [],
      };
      const tierInput: TierInput = {
        confirmations: input.confirmations,
        skillTests: assessments.filter((a) => a.source === "skilltest" && a.total > 0).map((a, k) => ({ id: `t${k}`, skill: a.topic, percent: Math.round((a.correct / a.total) * 100), at: "2026-01-01T00:00:00Z" })),
        assessments: [],
        mock: assessments.filter((a) => a.source !== "skilltest"),
        githubProjects: [],
      };
      for (const n of names) {
        const status = skillStatus(n, input).status;
        expect(skillTier(skillEvidence(n, tierInput)) === "verified").toBe(status === "verified");
      }
    }
  });
});
