import { describe, expect, it } from "vitest";
import { evaluateEligibility } from "./eligibility";
import { APPEAL_REASON_MAX, APPEAL_REASON_MIN, appealableRules, canAppeal, nextAppeal } from "./appeals";

const drive = { minCgpa: 7.5, maxBacklogs: 0, requiredSkills: ["SQL"], preferredSkills: [], allowedBranches: ["CSE"] };

describe("appealable rules", () => {
  it("lists the failed CGPA, backlog and branch rules with the exact message", () => {
    const r = evaluateEligibility(drive, { cgpa: 7, backlogs: 2, branch: "ECE" }, [{ name: "SQL", status: "verified" }]);
    expect(appealableRules(r).map((x) => x.ruleId).sort()).toEqual(["allowed_branches", "max_backlogs", "min_cgpa"]);
    expect(appealableRules(r).find((x) => x.ruleId === "min_cgpa")!.message).toContain("CGPA of 7.5");
  });
  it("skill gaps are not appealable (they use the qualifier)", () => {
    const r = evaluateEligibility(drive, { cgpa: 8, backlogs: 0, branch: "CSE" }, []);
    expect(r.reasons.some((x) => x.ruleId === "required_skills" && x.status === "not_met")).toBe(true);
    expect(appealableRules(r)).toEqual([]);
  });
  it("a rule that needs confirmation is not appealable either", () => {
    const r = evaluateEligibility(drive, { branch: "CSE" }, [{ name: "SQL", status: "verified" }]);
    expect(appealableRules(r)).toEqual([]);
  });
});

describe("canAppeal", () => {
  const now = new Date("2026-06-01T00:00:00Z");
  it("is closed after the deadline or on a drive that is not published", () => {
    expect(canAppeal({ status: "published", deadline: "2026-06-02T00:00:00Z" }, now)).toBe(true);
    expect(canAppeal({ status: "published", deadline: null }, now)).toBe(true);
    expect(canAppeal({ status: "published", deadline: "2026-05-31T00:00:00Z" }, now)).toBe(false);
    expect(canAppeal({ status: "closed", deadline: "2026-06-02T00:00:00Z" }, now)).toBe(false);
  });
});

describe("appeal states", () => {
  it("only a pending appeal can be decided or withdrawn", () => {
    expect(nextAppeal("pending", "accept")).toBe("accepted");
    expect(nextAppeal("pending", "reject")).toBe("rejected");
    expect(nextAppeal("pending", "withdraw")).toBe("withdrawn");
    expect(() => nextAppeal("accepted", "reject")).toThrow(/already/);
  });
  it("the reason has a minimum and a maximum length", () => {
    expect([APPEAL_REASON_MIN, APPEAL_REASON_MAX]).toEqual([10, 1000]);
  });
});
