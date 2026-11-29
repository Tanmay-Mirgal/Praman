import { describe, expect, it } from "vitest";
import { runWithTenant } from "../db/context";
import { DemandSnapshot, Drive, SkillTest, Tenant } from "../db/models";
import { recordDemandSnapshot } from "../modules/cohort/service";
import { loginAgent } from "./helpers";
import { useMockHarness } from "./aimockHarness";

const h = useMockHarness();
const DAY = 864e5;
const BRANCH = "Zig Engineering";
async function zigStudent(name: string, state: "verified" | "expired" | "none", branch = BRANCH) {
  const s = await h.student(name);
  await s.put("/api/me/profile/basics").send({ name, collegeEmail: `${name.toLowerCase().replace(/[^a-z]/g, "")}@college.edu`, branch, gradYear: 2026, targetRole: "Backend Developer" });
  await s.put("/api/me/profile/skills").send({ skills: [{ name: "Zig" }] });
  if (state !== "none") await h.inTenant(() => SkillTest.create({ userId: s.id, skill: "Zig", status: "passed", correct: 9, total: 10, percent: 90, completedAt: new Date(Date.now() - (state === "expired" ? 400 : 3) * DAY), expiresAt: new Date() }));
  return s;
}
const zigDrive = () => h.inTenant(() => Drive.create({ company: "ZigCo", roleTitle: "SDE", status: "published", deadline: new Date(Date.now() + 7 * DAY), requiredSkills: ["Zig"], preferredSkills: [] }));
const officer = () => loginAgent(h.app, "officer.a@demo.test");
type Cell = { group: string; skill: string; students: number; verified: number; pct: number | null; suppressed: boolean };

describe("cohort heatmap", () => {
  it("shows the verified share per branch, counting expired proofs as not verified", async () => {
    await zigStudent("Heat Ann", "verified");
    await zigStudent("Heat Ben", "verified");
    await zigStudent("Heat Cat", "expired");
    await zigStudent("Heat Dan", "none");
    const body = (await (await officer()).get("/api/officer/cohort/heatmap?by=branch&skills=Zig")).body;
    const cell = (body.cells as Cell[]).find((c) => c.group === BRANCH)!;
    expect(cell).toMatchObject({ skill: "Zig", students: 4, verified: 2, pct: 50, suppressed: false });
  });

  it("suppresses a group with fewer than 3 students and groups by batch", async () => {
    await zigStudent("Small Sia", "verified", "Tiny Branch");
    const o = await officer();
    const byBranch = (await o.get("/api/officer/cohort/heatmap?by=branch&skills=Zig")).body.cells as Cell[];
    expect(byBranch.find((c) => c.group === "Tiny Branch")).toMatchObject({ students: 1, suppressed: true, pct: null });
    const byBatch = (await o.get("/api/officer/cohort/heatmap?by=batch&skills=Zig")).body;
    expect(byBatch.by).toBe("batch");
    expect(byBatch.groups).toContain("2026");
  });

  it("defaults to the most demanded skills when none are given", async () => {
    await zigDrive();
    const body = (await (await officer()).get("/api/officer/cohort/heatmap")).body;
    expect(body.skills).toContain("Zig");
  });

  it("only counts this college's students, and students cannot read it", async () => {
    const oB = await loginAgent(h.app, "officer.b@demo.test");
    const b = (await oB.get("/api/officer/cohort/heatmap?by=branch&skills=Zig")).body;
    expect((b.cells as Cell[]).some((c) => c.group === BRANCH)).toBe(false);
    const s = await h.student("Nosy Ned");
    expect((await s.get("/api/officer/cohort/heatmap")).status).toBe(403);
    expect((await s.get("/api/officer/demand")).status).toBe(403);
  });
});

describe("industry demand alignment", () => {
  it("compares demanded skills with the cohort's verified share, with the sample size", async () => {
    await zigDrive();
    const body = (await (await officer()).get("/api/officer/demand")).body;
    expect(body.drives).toBeGreaterThan(0);
    const zig = body.skills.find((s: { skill: string }) => s.skill === "Zig");
    expect(zig.drives).toBeGreaterThanOrEqual(1);
    expect(zig.demandPct).toBeGreaterThan(0);
    expect(zig.verifiedPct).toBeGreaterThanOrEqual(0);
    expect(zig.gap).not.toBeNull();
    expect(body.source).toMatch(/published drive/);
  });

  it("records one snapshot per tenant and week, however often it runs, and reports the trend", async () => {
    const tenantA = String((await Tenant.findOne({ name: "Demo College A" }))!._id);
    await runWithTenant(tenantA, async () => {
      await recordDemandSnapshot();
      await recordDemandSnapshot();
    });
    expect(await h.inTenant(() => DemandSnapshot.countDocuments({}))).toBe(1);
    const body = (await (await officer()).get("/api/officer/demand")).body;
    expect(body.trend).toMatchObject({ points: 1 });
    expect(body.skills[0].trend).toMatchObject({ direction: "flat" });
  });

  it("keeps snapshots apart by college", async () => {
    const oB = await loginAgent(h.app, "officer.b@demo.test");
    await oB.get("/api/officer/demand"); // reading records B's own snapshot
    const tenantB = String((await Tenant.findOne({ name: "Demo College B" }))!._id);
    const a = await h.inTenant(() => DemandSnapshot.find({}).lean());
    const bRows = await runWithTenant(tenantB, async () => await DemandSnapshot.find({}).lean());
    expect(a).toHaveLength(1);
    expect(bRows).toHaveLength(1);
    expect(String((bRows[0] as unknown as { tenantId: unknown }).tenantId)).not.toBe(String((a[0] as unknown as { tenantId: unknown }).tenantId));
  });
});
