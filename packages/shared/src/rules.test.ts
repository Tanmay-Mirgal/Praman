import { describe, expect, it } from "vitest";
import { buildSnapshot, evaluate, hashSnapshot, replay, ruleSetDefinitionSchema, type RuleSetDefinition } from "./rules";

const defn: RuleSetDefinition = {
  rules: [
    { id: "r1", type: "min_cgpa", value: 7.0, label: "CGPA >= 7.0" },
    { id: "r2", type: "max_backlogs", value: 0, label: "No active backlogs" },
    { id: "r3", type: "required_verified_skills", skills: ["java", "sql"], minCount: 1, label: "At least 1 of: Java, SQL verified" },
  ],
};

const reason = (r: ReturnType<typeof evaluate>, id: string) => r.reasons.find((x) => x.ruleId === id)!;

describe("rules engine", () => {
  it("passes when every rule is met", () => {
    const r = evaluate({ cgpa: 8, backlogs: 0 }, ["sql"], defn);
    expect(r.eligible).toBe(true);
    expect(r.reasons.every((x) => x.passed)).toBe(true);
  });

  it("min_cgpa: fail, boundary pass, and missing CGPA", () => {
    expect(reason(evaluate({ cgpa: 6.9, backlogs: 0 }, ["java"], defn), "r1")).toMatchObject({ passed: false });
    expect(reason(evaluate({ cgpa: 7.0, backlogs: 0 }, ["java"], defn), "r1").passed).toBe(true);
    const missing = evaluate({ backlogs: 0 }, ["java"], defn);
    expect(reason(missing, "r1").passed).toBe(false);
    expect(reason(missing, "r1").message).toMatch(/No CGPA/);
  });

  it("max_backlogs: fail with plain-words message, pass at the limit", () => {
    const r = evaluate({ cgpa: 8, backlogs: 2 }, ["java"], defn);
    expect(r.eligible).toBe(false);
    expect(reason(r, "r2").message).toMatch(/2 active backlog/);
    expect(reason(evaluate({ cgpa: 8, backlogs: 0 }, ["java"], defn), "r2").passed).toBe(true);
  });

  it("required_verified_skills: counts only listed verified skills", () => {
    expect(reason(evaluate({ cgpa: 8, backlogs: 0 }, ["python"], defn), "r3").passed).toBe(false);
    expect(reason(evaluate({ cgpa: 8, backlogs: 0 }, [], defn), "r3").message).toMatch(/need 1/);
    const two: RuleSetDefinition = { rules: [{ ...(defn.rules[2] as object), minCount: 2 } as RuleSetDefinition["rules"][number]] };
    expect(evaluate({}, ["java"], two).eligible).toBe(false);
    expect(evaluate({}, ["java", "sql"], two).eligible).toBe(true);
  });

  it("replay returns an identical result and the snapshot hash is stable", () => {
    const user = { cgpa: 6.5, backlogs: 1 };
    const snapshot = buildSnapshot(user, ["sql", "java", "sql"]);
    const original = evaluate(snapshot, snapshot.verifiedSkillIds, defn);
    expect(replay(snapshot, defn)).toEqual(original);
    expect(snapshot.verifiedSkillIds).toEqual(["java", "sql"]); // sorted + deduped
    // hash is independent of input order
    expect(hashSnapshot(buildSnapshot(user, ["java", "sql"]))).toBe(hashSnapshot(snapshot));
    expect(hashSnapshot({ ...snapshot, cgpa: 6.6 })).not.toBe(hashSnapshot(snapshot));
  });

  it("schema rejects duplicate rule ids and unknown types", () => {
    expect(ruleSetDefinitionSchema.safeParse({ rules: [defn.rules[0], defn.rules[0]] }).success).toBe(false);
    expect(ruleSetDefinitionSchema.safeParse({ rules: [{ id: "x", type: "nope", label: "" }] }).success).toBe(false);
    expect(ruleSetDefinitionSchema.safeParse(defn).success).toBe(true);
  });
});
