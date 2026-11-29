import { describe, expect, it } from "vitest";
import { milestoneProofRule, prioritiseMilestones } from "./roadmapProof";
import { skillEvidence, skillTier, type TierInput } from "./skillTiers";

const repo = (o: Partial<Parameters<typeof milestoneProofRule>[1]> = {}) => ({ fork: false, ownerIsStudent: true, detectedSkills: ["Express", "MongoDB"], ...o });

describe("milestoneProofRule", () => {
  it("accepts the student's own non-fork repo that uses the skill", () => {
    expect(milestoneProofRule({ skill: "Express" }, repo())).toEqual({ ok: true, reason: "The repository uses Express." });
    expect(milestoneProofRule({ skill: "express" }, repo()).ok).toBe(true);
  });
  it("rejects a fork, someone else's repo, or a repo that does not use the skill", () => {
    expect(milestoneProofRule({ skill: "Express" }, repo({ fork: true })).ok).toBe(false);
    expect(milestoneProofRule({ skill: "Express" }, repo({ ownerIsStudent: false })).ok).toBe(false);
    const r = milestoneProofRule({ skill: "Redis" }, repo());
    expect(r.ok).toBe(false);
    expect(r.reason).toContain("Redis");
  });
});

describe("prioritiseMilestones", () => {
  it("puts skills open drives need first, then mock weak topics, then the rest in their order", () => {
    expect(prioritiseMilestones(["Docker", "SQL"], ["Arrays"], ["Git", "Arrays", "SQL", "Docker", "React"])).toEqual(["Docker", "SQL", "Arrays", "Git", "React"]);
  });
  it("matches skills loosely, ignores unknown ones and keeps every milestone exactly once", () => {
    const out = prioritiseMilestones(["node.js", "Haskell"], [], ["Git", "Node.js"]);
    expect(out).toEqual(["Node.js", "Git"]);
    expect(prioritiseMilestones([], [], [])).toEqual([]);
  });
});

describe("roadmap project evidence", () => {
  const input = (over: Partial<TierInput> = {}): TierInput => ({ confirmations: [], skillTests: [], assessments: [], mock: [], githubProjects: [], roadmapProjects: [], ...over });
  it("gives project-backed evidence and never verified", () => {
    const ev = skillEvidence("Express", input({ roadmapProjects: [{ id: "m1", skill: "Express", repoFullName: "me/api", at: new Date().toISOString() }] }));
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ source: "roadmap_project", tier: "project_backed" });
    expect(skillTier(ev)).toBe("project_backed");
  });
  it("older inputs without roadmapProjects still work", () => {
    expect(skillEvidence("Express", { confirmations: [], skillTests: [], assessments: [], mock: [], githubProjects: [] })).toEqual([]);
  });
});
