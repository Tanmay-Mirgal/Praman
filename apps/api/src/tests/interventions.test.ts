import { describe, expect, it } from "vitest";
import { Application, Drive, SkillTest } from "../db/models";
import { loginAgent } from "./helpers";
import { useMockHarness } from "./aimockHarness";

const h = useMockHarness();
const DAY = 864e5;
const tick = () => new Promise((r) => setTimeout(r, 15));
async function zig(name: string, branch = "Zig Engineering") {
  const s = await h.student(name);
  await s.put("/api/me/profile/basics").send({ name, collegeEmail: `${name.toLowerCase().replace(/[^a-z]/g, "")}@college.edu`, branch, gradYear: 2026, targetRole: "Backend Developer" });
  await s.put("/api/me/profile/skills").send({ skills: [{ name: "Zig" }] });
  return s;
}
const verify = (userId: string, skill = "Zig") => h.inTenant(() => SkillTest.create({ userId, skill, status: "passed", correct: 9, total: 10, percent: 90, completedAt: new Date(), expiresAt: new Date() }));
const drive = () => h.inTenant(() => Drive.create({ company: "ZigCo", roleTitle: "SDE", status: "published", deadline: new Date(Date.now() + 7 * DAY), requiredSkills: ["Zig"], preferredSkills: [] }));
const officer = () => loginAgent(h.app, "officer.a@demo.test");
const apply = (userId: string, driveId: unknown, stage: string) => h.inTenant(() => Application.create({ userId, driveId, stage, stageHistory: [] }));
const plan = (o: Awaited<ReturnType<typeof officer>>, studentIds: string[], extra: Record<string, unknown> = {}) => o.post("/api/officer/interventions").send({ skill: "Zig", studentIds, plannedFor: new Date(Date.now() + 3 * DAY).toISOString(), ...extra });

describe("preseason interventions", () => {
  it("recommends a session for a skill employers ask for and students cannot prove, naming the students", async () => {
    await drive();
    const a = await zig("Rec Ann");
    const b = await zig("Rec Ben");
    const r = (await (await officer()).get("/api/officer/interventions/recommendations?skills=Zig")).body.recommendations as Array<{ skill: string; students: Array<{ id: string; name: string }>; reason: string }>;
    const z = r.find((x) => x.skill === "Zig")!;
    expect(z.students.map((s) => s.id)).toEqual(expect.arrayContaining([a.id, b.id]));
    expect(z.students.find((s) => s.id === a.id)!.name).toBe("Rec Ann");
    expect(z.reason).toContain("Zig");
  });

  it("creating one stores a baseline of who already has the skill and the students' application history", async () => {
    const d = await drive();
    const a = await zig("Base Abe");
    const b = await zig("Base Bea");
    await verify(a.id);
    await apply(a.id, d._id, "applied");
    const res = await plan(await officer(), [a.id, b.id], { note: "Evening workshop" });
    expect(res.status).toBe(201);
    expect(res.body.intervention).toMatchObject({ skill: "Zig", status: "planned", note: "Evening workshop", participants: 2, baseline: { verified: 1, applied: 1, shortlisted: 0 } });
  });

  it("gain shows who was verified after the baseline and the shortlist-rate change, as a change not a cause", async () => {
    const d = await drive();
    const a = await zig("Gain Gus");
    const b = await zig("Gain Gia");
    await apply(a.id, d._id, "applied"); // before: 1 applied, 0 shortlisted
    const o = await officer();
    const id = (await plan(o, [a.id, b.id])).body.intervention.id;
    await tick();
    await verify(a.id);
    await verify(b.id);
    expect((await o.post(`/api/officer/interventions/${id}/complete`).send({})).status).toBe(200);
    await tick();
    await apply(b.id, d._id, "shortlisted"); // after: 1 applied, 1 shortlisted
    const got = (await o.get("/api/officer/interventions")).body.interventions.find((x: { id: string }) => x.id === id);
    expect(got.status).toBe("completed");
    expect(got.gain).toMatchObject({ verifiedLift: 2, verifiedNow: 2, participants: 2, shortlistRateDelta: 100, applicationsBefore: 1, applicationsAfter: 1 });
    expect(got.gain.note).toMatch(/not proof/i);
  });

  it("an intervention with no applications afterwards has no shortlist delta", async () => {
    const a = await zig("Quiet Quin");
    const o = await officer();
    const id = (await plan(o, [a.id])).body.intervention.id;
    const got = (await o.get("/api/officer/interventions")).body.interventions.find((x: { id: string }) => x.id === id);
    expect(got.gain.shortlistRateDelta).toBeNull();
  });

  it("completing twice is 409", async () => {
    const a = await zig("Twice Tia");
    const o = await officer();
    const id = (await plan(o, [a.id])).body.intervention.id;
    expect((await o.post(`/api/officer/interventions/${id}/complete`).send({})).status).toBe(200);
    expect((await o.post(`/api/officer/interventions/${id}/complete`).send({})).status).toBe(409);
  });

  it("rejects students from another college, an empty list, and bad dates", async () => {
    const o = await officer();
    const other = await h.studentB("Alien Al");
    expect((await plan(o, [other.id])).status).toBe(400);
    expect((await plan(o, [])).status).toBe(400);
    const a = await zig("Date Dee");
    expect((await plan(o, [a.id], { plannedFor: "not a date" })).status).toBe(400);
  });

  it("another college's officer cannot see or complete it; students are refused", async () => {
    const a = await zig("Iso Ivo");
    const o = await officer();
    const id = (await plan(o, [a.id])).body.intervention.id;
    const oB = await loginAgent(h.app, "officer.b@demo.test");
    expect((await oB.get("/api/officer/interventions")).body.interventions.some((x: { id: string }) => x.id === id)).toBe(false);
    expect((await oB.post(`/api/officer/interventions/${id}/complete`).send({})).status).toBe(404);
    expect((await a.get("/api/officer/interventions")).status).toBe(403);
  });
});
