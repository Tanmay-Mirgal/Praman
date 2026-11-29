import { describe, expect, it } from "vitest";
import { buildHeatmap, MIN_COHORT_CELL, type CohortRow } from "./cohort";

const row = (branch: string | null, batch: number | null, skills: CohortRow["skills"]): CohortRow => ({ branch, batch, skills });
const many = (n: number, branch: string, skills: CohortRow["skills"]) => Array.from({ length: n }, () => row(branch, 2026, skills));

describe("buildHeatmap", () => {
  it("counts verified and project-backed students per branch and skill", () => {
    const rows = [...many(2, "CSE", { SQL: "verified" }), row("CSE", 2026, { SQL: "project_backed" }), row("CSE", 2026, { SQL: "missing" })];
    const h = buildHeatmap(rows, ["SQL"], "branch");
    expect(h.groups).toEqual(["CSE"]);
    expect(h.cells).toEqual([{ group: "CSE", skill: "SQL", students: 4, verified: 2, projectBacked: 1, pct: 50, suppressed: false }]);
  });
  it("cells under 3 students are suppressed, not shown as a percentage", () => {
    expect(MIN_COHORT_CELL).toBe(3);
    const h = buildHeatmap([row("ECE", 2026, { SQL: "verified" }), row("ECE", 2026, { SQL: "verified" })], ["SQL"], "branch");
    expect(h.cells[0]).toMatchObject({ students: 2, suppressed: true, pct: null });
  });
  it("expired, claimed and missing skills are not verified", () => {
    const h = buildHeatmap(many(3, "CSE", { SQL: "expired", Git: "claimed" }), ["SQL", "Git", "Go"], "branch");
    expect(h.cells.map((c) => [c.skill, c.verified, c.pct])).toEqual([["SQL", 0, 0], ["Git", 0, 0], ["Go", 0, 0]]);
  });
  it("groups by batch, with unknown branch or batch under one label", () => {
    const rows = [...many(3, "CSE", { SQL: "verified" }), row(null, null, {}), row(null, 2027, {})];
    expect(buildHeatmap(rows, ["SQL"], "batch").groups).toEqual(["2026", "2027", "Unknown"]);
    expect(buildHeatmap(rows, ["SQL"], "branch").groups).toEqual(["CSE", "Unknown"]);
  });
  it("an empty cohort or no skills gives no cells and no NaN", () => {
    expect(buildHeatmap([], ["SQL"], "branch")).toEqual({ by: "branch", groups: [], skills: ["SQL"], cells: [], minCell: 3 });
    expect(buildHeatmap(many(3, "CSE", {}), [], "branch").cells).toEqual([]);
  });
});
