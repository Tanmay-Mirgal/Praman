import { describe, expect, it } from "vitest";
import { branchAllowed, evaluateAcademics, normBranch } from "./academics";
import { evaluateEligibility } from "./eligibility";
import { ELIGIBILITY_GOLDEN } from "./eligibility.golden";

describe("branch cutoffs", () => {
  it("treats common spellings of a branch as the same", () => {
    expect(normBranch("Computer Science & Engineering")).toBe(normBranch("CSE"));
    expect(normBranch("computer science and engineering")).toBe(normBranch("CS"));
    expect(normBranch("Information Technology")).toBe(normBranch("IT"));
    expect(normBranch("Electronics and Communication")).toBe(normBranch("ECE"));
  });
  it("allows a listed branch and refuses an unlisted one", () => {
    expect(branchAllowed("CSE", ["Computer Science"])).toBe("met");
    expect(branchAllowed("ECE", ["CSE", "IT"])).toBe("not_met");
  });
  it("needs confirmation, never a silent fail, when the branch is unknown or missing", () => {
    expect(branchAllowed(null, ["CSE"])).toBe("needs_confirmation");
    expect(branchAllowed("Robotics", ["CSE"])).toBe("needs_confirmation");
  });
  it("no list means every branch is allowed", () => {
    expect(branchAllowed("Anything", [])).toBe("met");
    expect(branchAllowed(null, [])).toBe("met");
  });
});

describe("academic rules", () => {
  it("keeps the exact messages of the CGPA and backlog rules", () => {
    const r = evaluateAcademics({ minCgpa: 8, maxBacklogs: 0 }, { cgpa: 7, backlogs: 1 });
    expect(r.status).toBe("not_met");
    expect(r.reasons.map((x) => x.message)).toEqual([
      "Not met: this drive needs a CGPA of 8 and your confirmed CGPA is 7.",
      "Not met: the limit is 0 and your confirmed backlog count is 1.",
    ]);
    expect(evaluateAcademics({ minCgpa: 8 }, { selfCgpa: 8.2 }).reasons[0].message).toBe("Needs confirmation: you entered 8.2, but your placement officer has not confirmed your CGPA yet.");
  });
  it("adds a branch rule only when the drive lists branches", () => {
    expect(evaluateAcademics({ minCgpa: 7 }, { cgpa: 8 }).reasons.map((r) => r.ruleId)).toEqual(["min_cgpa"]);
    const r = evaluateAcademics({ allowedBranches: ["CSE", "IT"] }, { branch: "ECE" });
    expect(r.status).toBe("not_met");
    expect(r.reasons[0]).toMatchObject({ ruleId: "allowed_branches", status: "not_met" });
    expect(evaluateAcademics({ allowedBranches: ["CSE"] }, { branch: undefined }).status).toBe("needs_confirmation");
  });
  it("combines rule statuses: not_met beats needs_confirmation beats met", () => {
    expect(evaluateAcademics({}, {}).status).toBe("met");
    expect(evaluateAcademics({ minCgpa: 7 }, {}).status).toBe("needs_confirmation");
    expect(evaluateAcademics({ minCgpa: 7, maxBacklogs: 0 }, { backlogs: 2 }).status).toBe("not_met");
  });
});

describe("evaluateEligibility is unchanged", () => {
  it("reproduces the outputs captured before the refactor", () => {
    const cases = [
      [{ minCgpa: 7.5, maxBacklogs: 0, requiredSkills: ["React"], preferredSkills: ["Docker"] }, { cgpa: 8, backlogs: 0 }, [{ name: "react", status: "verified" }]],
      [{ minCgpa: 8, maxBacklogs: 1, requiredSkills: [], preferredSkills: [] }, { cgpa: 7, backlogs: 3 }, []],
      [{ minCgpa: 8, maxBacklogs: 0, requiredSkills: ["SQL", "Git"], preferredSkills: [] }, { selfCgpa: 8.2 }, [{ name: "SQL", status: "self_declared" }]],
      [{ requiredSkills: ["Python"], preferredSkills: [] }, {}, []],
    ] as const;
    const got = cases.map(([c, a, h]) => evaluateEligibility(c as never, a as never, h as never));
    expect(JSON.parse(JSON.stringify(got))).toEqual(JSON.parse(JSON.stringify(ELIGIBILITY_GOLDEN)));
  });
});
