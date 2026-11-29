import { describe, expect, it } from "vitest";
import { MUST_HAVE_CAP, jdParseSchema, normalizeJdParse } from "./jd";

const raw = (o: Partial<ReturnType<typeof jdParseSchema.parse>> = {}) => jdParseSchema.parse({ mustHave: [], goodToHave: [], minCgpa: null, maxBacklogs: null, allowedBranches: [], ctcLpa: null, notes: "", ...o });

describe("JD parse normalisation", () => {
  it("caps must-haves at 5 in the model's order and drops the rest", () => {
    const r = normalizeJdParse(raw({ mustHave: ["React", "Node.js", "SQL", "Git", "Docker", "AWS", "Linux", "Redis"] }));
    expect(MUST_HAVE_CAP).toBe(5);
    expect(r.mustHave).toEqual(["React", "Node.js", "SQL", "Git", "Docker"]);
    expect(r.goodToHave).toEqual([]);
  });
  it("canonicalises aliases, dedupes, and never lets a must-have also be good-to-have", () => {
    const r = normalizeJdParse(raw({ mustHave: ["NodeJS", "node.js", "ReactJS"], goodToHave: ["React", "Docker", "docker", "Kubernetes"] }));
    expect(r.mustHave).toEqual(["Node.js", "React"]);
    expect(r.goodToHave).toEqual(["Docker", "Kubernetes"]);
  });
  it("keeps skills that are not in the catalog when the text names them, trimmed", () => {
    expect(normalizeJdParse(raw({ mustHave: ["  Elixir "] })).mustHave).toEqual(["Elixir"]);
  });
  it("limits good-to-have to 10", () => {
    const many = Array.from({ length: 14 }, (_, i) => `Skill${i}`);
    expect(normalizeJdParse(raw({ goodToHave: many })).goodToHave).toHaveLength(10);
  });
  it("clamps impossible cutoffs to null and keeps sensible ones", () => {
    expect(normalizeJdParse(raw({ minCgpa: 12 })).minCgpa).toBeNull();
    expect(normalizeJdParse(raw({ minCgpa: -1 })).minCgpa).toBeNull();
    expect(normalizeJdParse(raw({ minCgpa: 7.5, maxBacklogs: 0, ctcLpa: 12 }))).toMatchObject({ minCgpa: 7.5, maxBacklogs: 0, ctcLpa: 12 });
    expect(normalizeJdParse(raw({ maxBacklogs: -2, ctcLpa: -5 }))).toMatchObject({ maxBacklogs: null, ctcLpa: null });
    expect(normalizeJdParse(raw({ ctcLpa: 5000 })).ctcLpa).toBeNull();
  });
  it("keeps branch names as written, deduped", () => {
    expect(normalizeJdParse(raw({ allowedBranches: ["CSE", " IT ", "cse"] })).allowedBranches).toEqual(["CSE", "IT"]);
  });
  it("tolerates missing optional fields in the model reply", () => {
    const r = jdParseSchema.parse({ mustHave: ["React"] });
    expect(r).toMatchObject({ goodToHave: [], minCgpa: null, allowedBranches: [], notes: "" });
  });
});
