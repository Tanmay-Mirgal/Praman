import { describe, expect, it } from "vitest";
import { gapBreakdown, rankCompanies, type DriveFitInput, type FitSkill } from "./companyFit";

const sk = (skill: string, tier: FitSkill["tier"], kind: FitSkill["kind"] = "required"): FitSkill => ({ skill, tier, kind });
const drive = (o: Partial<DriveFitInput> & { driveId: string; company: string }): DriveFitInput => ({ roleTitle: "SDE", deadline: "2026-12-10T00:00:00Z", ctcLpa: null, score: 50, bucket: "borderline", academics: "met", tab: "ready", skills: [], ...o });

describe("rankCompanies", () => {
  it("keeps the best drive per company and counts the rest", () => {
    const r = rankCompanies([drive({ driveId: "a1", company: "Acme", score: 60 }), drive({ driveId: "a2", company: "acme", score: 90 }), drive({ driveId: "b1", company: "Beta", score: 70 })]);
    expect(r.map((x) => [x.company, x.driveId, x.otherDrives])).toEqual([["acme", "a2", 1], ["Beta", "b1", 0]]);
  });
  it("sorts by score, then the earlier deadline, then name", () => {
    const r = rankCompanies([drive({ driveId: "1", company: "Zed", score: 80, deadline: "2026-12-20T00:00:00Z" }), drive({ driveId: "2", company: "Yak", score: 80, deadline: "2026-12-05T00:00:00Z" }), drive({ driveId: "3", company: "Xan", score: 80, deadline: null })]);
    expect(r.map((x) => x.company)).toEqual(["Yak", "Zed", "Xan"]);
  });
  it("a company the student is academically blocked from ranks below ones they can apply to", () => {
    const r = rankCompanies([drive({ driveId: "1", company: "Blocked", score: 100, academics: "not_met", bucket: "below_threshold" }), drive({ driveId: "2", company: "Open", score: 40 })]);
    expect(r.map((x) => x.company)).toEqual(["Open", "Blocked"]);
  });
  it("no drives gives an empty list", () => {
    expect(rankCompanies([])).toEqual([]);
  });
});

describe("gapBreakdown", () => {
  it("splits the required skills by tier and lists expired ones apart from missing", () => {
    const g = gapBreakdown([sk("SQL", "verified"), sk("React", "project_backed"), sk("Node.js", "claimed"), sk("Docker", "expired"), sk("Go", "missing"), sk("Redis", "missing", "preferred")]);
    expect(g).toMatchObject({ verified: ["SQL"], projectBacked: ["React"], claimed: ["Node.js"], expired: ["Docker"], missing: ["Go"], requiredVerified: 1, requiredTotal: 5 });
  });
  it("names the next step: refresh an expired skill, add a missing one, verify the rest", () => {
    expect(gapBreakdown([sk("SQL", "verified"), sk("Docker", "expired")]).nextStep).toEqual({ skill: "Docker", action: "refresh" });
    expect(gapBreakdown([sk("Go", "missing"), sk("Docker", "claimed")]).nextStep).toEqual({ skill: "Go", action: "add" });
    expect(gapBreakdown([sk("Docker", "claimed")]).nextStep).toEqual({ skill: "Docker", action: "verify" });
    expect(gapBreakdown([sk("SQL", "verified")]).nextStep).toBeNull();
  });
  it("a drive with no required skills has nothing to close", () => {
    expect(gapBreakdown([])).toMatchObject({ requiredTotal: 0, requiredVerified: 0, nextStep: null });
  });
});
