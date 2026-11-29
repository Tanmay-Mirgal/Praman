import { describe, expect, it, beforeEach } from "vitest";
import { runWithTenant } from "../db/context";
import { Application, Assessment, Drive, SkillTest, Tenant } from "../db/models";
import { resetAssessmentLimits } from "../modules/assessments/router";
import { loginAgent } from "./helpers";
import { useMockHarness, type Student } from "./aimockHarness";

const h = useMockHarness();
beforeEach(() => resetAssessmentLimits());
const DAY = 864e5;

async function learner(name: string, skills: string[], over: { cgpa?: number; branch?: string } = {}) {
  const s = await h.student(name);
  await s.put("/api/me/profile/basics").send({ name, collegeEmail: `${name.toLowerCase().replace(/\s/g, "")}@college.edu`, branch: over.branch ?? "CSE", gradYear: 2026, targetRole: "Full-Stack Developer" });
  await s.put("/api/me/profile/skills").send({ skills: skills.map((n) => ({ name: n })) });
  if (over.cgpa !== undefined) {
    const officer = await loginAgent(h.app, "officer.a@demo.test");
    expect((await officer.patch(`/api/officer/students/${s.id}/academics`).send({ cgpa: over.cgpa, backlogs: 0 })).status).toBe(200);
  }
  return s;
}
const verify = (s: Student, ...skills: string[]) => Promise.all(skills.map((skill) => h.inTenant(() => SkillTest.create({ userId: s.id, skill, status: "passed", correct: 9, total: 10, percent: 90, completedAt: new Date(), expiresAt: new Date() }))));
const makeDrive = (over: Record<string, unknown> = {}) => h.inTenant(() => Drive.create({ company: "Acme", roleTitle: "SDE", status: "published", deadline: new Date(Date.now() + 7 * DAY), requiredSkills: ["React", "Node.js", "SQL"], preferredSkills: ["Docker"], minCgpa: 7, ctcLpa: 12, ...over }));
interface Row {
  id: string;
  eligibility: { required: unknown[]; verdict: string };
  match: { mustHave: unknown[]; academics: string; score: number };
  [k: string]: unknown;
}
const rowOf = async (s: Student, driveId: unknown) => ((await s.get("/api/me/drives")).body.drives as Row[]).find((d) => d.id === String(driveId))!;

describe("drive tabs and weighted match", () => {
  it("puts each student in the right tab with their score, gaps and qualifier", async () => {
    const d = await makeDrive();
    const ready = await learner("Ready Rhea", ["React", "Node.js", "SQL"], { cgpa: 8 });
    await verify(ready, "React", "Node.js", "SQL");
    const almost = await learner("Almost Abe", ["React", "Node.js"], { cgpa: 8 });
    await verify(almost, "React");
    const far = await learner("Far Fia", ["React"], { cgpa: 8 });
    const lowCgpa = await learner("Low Lou", ["React", "Node.js", "SQL"], { cgpa: 6 });
    await verify(lowCgpa, "React", "Node.js", "SQL");

    expect(await rowOf(ready, d._id)).toMatchObject({ tab: "ready", qualifier: null, ctcLpa: 12, match: { score: 100, bucket: "auto_shortlisted", missingMustHaves: [] } });
    const a = await rowOf(almost, d._id);
    expect(a).toMatchObject({ tab: "almost", match: { bucket: "below_threshold", missingMustHaves: ["SQL"], unverifiedMustHaves: ["Node.js", "SQL"] }, qualifier: { skills: ["Node.js", "SQL"], minutes: 10, questions: 10 } });
    expect(a.match.mustHave).toEqual([{ skill: "React", tier: "verified" }, { skill: "Node.js", tier: "claimed" }, { skill: "SQL", tier: null }]);
    expect(await rowOf(far, d._id)).toMatchObject({ tab: "all", qualifier: null });
    expect(await rowOf(lowCgpa, d._id)).toMatchObject({ tab: "all", match: { bucket: "below_threshold" } });
  });

  it("keeps the legacy eligibility object on every row", async () => {
    const d = await makeDrive();
    const s = await learner("Legacy Len", ["React"], { cgpa: 8 });
    const row = await rowOf(s, d._id);
    expect(row.eligibility).toHaveProperty("verdict");
    expect(row.eligibility.required).toHaveLength(3);
  });

  it("refuses to apply from the almost tab and says which skills a qualifier would cover", async () => {
    const d = await makeDrive();
    const s = await learner("Gap Gina", ["React", "Node.js"], { cgpa: 8 });
    await verify(s, "React");
    const r = await s.post("/api/me/applications").send({ driveId: String(d._id) });
    expect(r.status).toBe(403);
    expect(r.body.error.code).toBe("not_ready");
    expect(r.body.error.details).toMatchObject({ missingMustHaves: ["SQL"], qualifier: ["Node.js", "SQL"] });
  });

  it("passing the qualifier unlocks the drive and the same apply then succeeds", async () => {
    const d = await makeDrive();
    const s = await learner("Unlock Ugo", ["React", "Node.js"], { cgpa: 8 });
    await verify(s, "React");
    const p = (await s.post("/api/me/assessments/prepare").send({ kind: "qualifier", driveId: String(d._id) })).body;
    await s.post(`/api/me/assessments/${p.id}/start`).send({});
    const stored = (await h.inTenant(() => Assessment.findById(p.id).lean()))!;
    const done = await s.post(`/api/me/assessments/${p.id}/submit`).send({ answers: stored.questions.map((q) => q.answerIndex) });
    expect(done.body).toMatchObject({ status: "passed", unlocked: { driveId: String(d._id) } });
    expect(await rowOf(s, d._id)).toMatchObject({ tab: "ready", match: { score: 100 } });
    const applied = await s.post("/api/me/applications").send({ driveId: String(d._id) });
    expect(applied.status).toBe(201);
    const app = await h.inTenant(() => Application.findOne({ userId: s.id }).lean());
    expect(app!.match).toMatchObject({ bucket: "auto_shortlisted", score: 100 });
  });

  it("lets a student with unconfirmed academics apply and records that on the application", async () => {
    const d = await makeDrive();
    const s = await learner("Unconfirmed Uri", ["React", "Node.js", "SQL"]);
    await verify(s, "React", "Node.js", "SQL");
    expect(await rowOf(s, d._id)).toMatchObject({ tab: "ready", match: { academics: "needs_confirmation" } });
    expect((await s.post("/api/me/applications").send({ driveId: String(d._id) })).status).toBe(201);
    expect((await h.inTenant(() => Application.findOne({ userId: s.id }).lean()))!.verdictAtApply).toBe("needs_confirmation");
  });

  it("applies the branch list: other branches are blocked, an unknown branch needs confirmation", async () => {
    const d = await makeDrive({ allowedBranches: ["ECE"], minCgpa: null });
    const cse = await learner("Branch Bo", ["React", "Node.js", "SQL"], { branch: "CSE" });
    await verify(cse, "React", "Node.js", "SQL");
    const blocked = await cse.post("/api/me/applications").send({ driveId: String(d._id) });
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe("not_eligible");
    const odd = await learner("Odd Ole", ["React", "Node.js", "SQL"], { branch: "Robotics" });
    await verify(odd, "React", "Node.js", "SQL");
    expect((await odd.post("/api/me/applications").send({ driveId: String(d._id) })).status).toBe(201);
  });

  it("still lists a drive and an old application that have no match data", async () => {
    const d = await makeDrive({ requiredSkills: [], preferredSkills: [], minCgpa: null, ctcLpa: undefined });
    const s = await learner("Old Olu", ["React"]);
    await h.inTenant(() => Application.create({ userId: s.id, driveId: d._id, stage: "applied", stageHistory: [] }));
    const row = await rowOf(s, d._id);
    expect(row).toMatchObject({ ctcLpa: null, application: { stage: "applied" }, match: { score: 100 } });
  });

  it("does not show another college's drives", async () => {
    const mine = await makeDrive({ company: "Mine Co" });
    const tenantB = String((await Tenant.findOne({ name: "Demo College B" }))!._id);
    const theirs = await runWithTenant(tenantB, async () => Drive.create({ company: "Theirs Co", roleTitle: "SDE", status: "published", deadline: new Date(Date.now() + 7 * DAY), requiredSkills: ["React"], preferredSkills: [] }));
    const s = await learner("Scoped Sue", ["React"]);
    const ids = ((await s.get("/api/me/drives")).body.drives as Array<{ id: string }>).map((r) => r.id);
    expect(ids).toContain(String(mine._id));
    expect(ids).not.toContain(String(theirs._id));
  });
});
