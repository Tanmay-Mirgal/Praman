import { beforeEach, describe, expect, it } from "vitest";
import { Assessment, Drive, SkillTest, Tenant } from "../db/models";
import { runWithTenant } from "../db/context";
import { setLlmDriver } from "../modules/aimock/llm";
import { resetAssessmentLimits } from "../modules/assessments/router";
import { fakeLlm } from "./aimockFakes";
import { useMockHarness, type Student } from "./aimockHarness";

const h = useMockHarness();
beforeEach(() => resetAssessmentLimits());

async function learner(name: string, skills: string[], role = "Full-Stack Developer") {
  const s = await h.student(name);
  await s.put("/api/me/profile/basics").send({ name, collegeEmail: `${name.toLowerCase().replace(/\s/g, "")}@college.edu`, branch: "CSE", gradYear: 2026, targetRole: role });
  await s.put("/api/me/profile/skills").send({ skills: skills.map((n) => ({ name: n })) });
  return s;
}
const verifySkill = (s: Student, skill: string) => h.inTenant(() => SkillTest.create({ userId: s.id, skill, status: "passed", correct: 9, total: 10, percent: 90, completedAt: new Date(), expiresAt: new Date() }));
const paper = (id: string) => h.inTenant(() => Assessment.findById(id).lean());
const prepare = (s: Student, body: Record<string, unknown>) => s.post("/api/me/assessments/prepare").send(body);
const skillsOf = async (s: Student) => Object.fromEntries(((await s.get("/api/me/profile")).body.skills as Array<{ name: string; tier: string; evidences: Array<{ source: string; refId: string }> }>).map((x) => [x.name, x]));
/** Answers a started paper: `rights[skill]` of that skill's questions are answered correctly, in paper order. */
async function answers(id: string, rights: Record<string, number>) {
  const a = (await paper(id))!;
  const used: Record<string, number> = {};
  return a.questions.map((q) => {
    const skill = q.skill!;
    used[skill] = (used[skill] ?? 0) + 1;
    return used[skill] <= (rights[skill] ?? 0) ? q.answerIndex : (q.answerIndex! + 1) % 4;
  });
}
async function drive(over: Record<string, unknown> = {}, tenant = h.tenant()) {
  return runWithTenant(tenant, async () => Drive.create({ company: "Acme", roleTitle: "SDE", status: "published", deadline: new Date(Date.now() + 7 * 864e5), requiredSkills: ["React", "Node.js", "SQL"], preferredSkills: [], ...over }));
}

describe("bundle assessments", () => {
  it("lists bundles for the student's role and marks what each would unlock", async () => {
    const s = await learner("Bundle Lister", ["JavaScript", "SQL"]);
    await verifySkill(s, "SQL");
    const r = (await s.get("/api/me/assessments/bundles")).body;
    const ids = r.bundles.map((b: { id: string }) => b.id);
    expect(ids).toEqual(expect.arrayContaining(["frontend", "backend", "databases"]));
    const frontend = r.bundles.find((b: { id: string }) => b.id === "frontend");
    expect(frontend.skills.find((x: { name: string }) => x.name === "JavaScript")).toEqual({ name: "JavaScript", tier: "claimed" });
    expect(frontend.skills.find((x: { name: string }) => x.name === "HTML")).toEqual({ name: "HTML", tier: null });
    expect(frontend).toMatchObject({ minutes: 20, questions: 24, unlocks: 6 });
    expect(r.bundles.find((b: { id: string }) => b.id === "databases").unlocks).toBe(4);
    expect(typeof r.nextBundleId).toBe("string");
  });

  it("writes 4 questions per skill and never sends the answer key before the attempt ends", async () => {
    const s = await learner("Paper Pia", ["Git"]);
    const p = await prepare(s, { kind: "bundle", bundleId: "backend" });
    expect(p.status).toBe(201);
    expect(p.body).toMatchObject({ kind: "bundle", questions: 20, minutes: 16 });
    const started = await s.post(`/api/me/assessments/${p.body.id}/start`).send({});
    expect(started.status).toBe(201);
    expect(started.body.questions).toHaveLength(20);
    const text = JSON.stringify(started.body);
    expect(text).not.toContain("answerIndex");
    expect(text).not.toContain("explanation");
    const stored = (await paper(p.body.id))!;
    expect(stored.questions.every((q) => q.answerIndex! >= 0 && q.options.length === 4)).toBe(true);
    const perSkill = stored.questions.reduce<Record<string, number>>((m, q) => ({ ...m, [q.skill!]: (m[q.skill!] ?? 0) + 1 }), {});
    expect(Object.values(perSkill)).toEqual([4, 4, 4, 4, 4]);
  });

  it("verifies each skill with 3 of 4 correct when the bundle total is at least 60%, and records bundle evidence", async () => {
    const s = await learner("Pass Pat", ["Node.js", "Express"]);
    const p = (await prepare(s, { kind: "bundle", bundleId: "backend" })).body;
    await s.post(`/api/me/assessments/${p.id}/start`).send({});
    const given = await answers(p.id, { "Node.js": 4, Express: 3, "REST APIs": 3, Git: 3, Testing: 1 });
    const r = await s.post(`/api/me/assessments/${p.id}/submit`).send({ answers: given });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ status: "passed", percent: 70, passedSkills: ["Node.js", "Express", "REST APIs", "Git"] });
    expect(JSON.stringify(r.body.review)).toContain("explanation");
    const got = await skillsOf(s);
    expect(got["Node.js"]).toMatchObject({ tier: "verified" });
    expect(got["Node.js"].evidences[0]).toMatchObject({ source: "bundle_assessment", refId: p.id });
    expect(got["REST APIs"]).toMatchObject({ tier: "verified" }); // not on the profile before: added when verified
  });

  it("one lucky perfect skill in an otherwise wrong bundle verifies nothing", async () => {
    const s = await learner("Lucky Lou", ["Node.js"]);
    const p = (await prepare(s, { kind: "bundle", bundleId: "backend" })).body;
    await s.post(`/api/me/assessments/${p.id}/start`).send({});
    const r = await s.post(`/api/me/assessments/${p.id}/submit`).send({ answers: await answers(p.id, { "Node.js": 4 }) });
    expect(r.body).toMatchObject({ status: "failed", passedSkills: [] });
    expect((await skillsOf(s))["Node.js"].tier).toBe("claimed");
  });

  it("a repeat submit returns the stored result and changes nothing", async () => {
    const s = await learner("Twice Tom", ["Git"]);
    const p = (await prepare(s, { kind: "bundle", bundleId: "backend" })).body;
    await s.post(`/api/me/assessments/${p.id}/start`).send({});
    const given = await answers(p.id, { "Node.js": 4, Express: 4, "REST APIs": 4, Git: 4, Testing: 4 });
    const first = await s.post(`/api/me/assessments/${p.id}/submit`).send({ answers: given });
    const again = await s.post(`/api/me/assessments/${p.id}/submit`).send({ answers: given.map(() => 0) });
    expect(again.status).toBe(200);
    expect(again.body).toEqual(first.body);
    expect((await skillsOf(s)).Git.evidences.filter((e) => e.source === "bundle_assessment")).toHaveLength(1);
  });

  it("leaving full screen ends the attempt for good and verifies nothing", async () => {
    const s = await learner("Leaver Lia", ["Git"]);
    const p = (await prepare(s, { kind: "bundle", bundleId: "backend" })).body;
    await s.post(`/api/me/assessments/${p.id}/start`).send({});
    expect((await s.post(`/api/me/assessments/${p.id}/violation`).send({ reason: "fullscreen_exit" })).body.status).toBe("violated");
    const r = await s.post(`/api/me/assessments/${p.id}/submit`).send({ answers: await answers(p.id, { Git: 4 }) });
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe("test_ended");
    expect((await skillsOf(s)).Git.tier).toBe("claimed");
  });

  it("an attempt that ran out of time cannot be submitted", async () => {
    const s = await learner("Late Lee", ["Git"]);
    const p = (await prepare(s, { kind: "bundle", bundleId: "backend" })).body;
    await s.post(`/api/me/assessments/${p.id}/start`).send({});
    await h.inTenant(() => Assessment.updateOne({ _id: p.id }, { $set: { expiresAt: new Date(Date.now() - 60_000) } }));
    const r = await s.post(`/api/me/assessments/${p.id}/submit`).send({ answers: await answers(p.id, { Git: 4 }) });
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe("time_up");
    expect((await paper(p.id))!.status).toBe("expired");
  });
});

describe("paper quality and access", () => {
  it("drops questions the blinded solver disagrees with, and keeps the paper whole when enough remain", async () => {
    fakeLlm.assessmentFlip = 2; // variants 0 and 1 are "wrong" for the solver
    const s = await learner("Flip Fay", ["Git"]);
    const p = (await prepare(s, { kind: "bundle", bundleId: "backend" })).body;
    const stored = (await paper(p.id))!;
    expect(stored.questions).toHaveLength(20);
    expect(stored.questions.some((q) => /Variant [01]\b/.test(q.text!))).toBe(false);
  });

  it("fails visibly and stores nothing when too many questions are doubtful", async () => {
    fakeLlm.assessmentFlip = 6; // only one question per skill survives
    const s = await learner("Doubt Dee", ["Git"]);
    const r = await prepare(s, { kind: "bundle", bundleId: "backend" });
    expect(r.status).toBe(502);
    expect(r.body.error.code).toBe("ai_failed");
    expect(await h.inTenant(() => Assessment.countDocuments({ userId: s.id }))).toBe(0);
  });

  it("without a model it says so and stores nothing", async () => {
    setLlmDriver(null);
    const s = await learner("Offline Ola", ["Git"]);
    const r = await prepare(s, { kind: "bundle", bundleId: "backend" });
    expect(r.status).toBe(503);
    expect(r.body.error.code).toBe("ai_not_configured");
    expect(await h.inTenant(() => Assessment.countDocuments({ userId: s.id }))).toBe(0);
  });

  it("another student cannot start, submit or end someone else's assessment", async () => {
    const owner = await learner("Owner Ora", ["Git"]);
    const other = await learner("Other Ola", ["Git"]);
    const p = (await prepare(owner, { kind: "bundle", bundleId: "backend" })).body;
    expect((await other.post(`/api/me/assessments/${p.id}/start`).send({})).status).toBe(404);
    expect((await other.post(`/api/me/assessments/${p.id}/submit`).send({ answers: [] })).status).toBe(404);
    expect((await other.post(`/api/me/assessments/${p.id}/violation`).send({ reason: "other" })).status).toBe(404);
  });

  it("limits how often papers can be requested", async () => {
    const s = await learner("Busy Bea", ["Git"]);
    for (let i = 0; i < 6; i++) expect((await prepare(s, { kind: "bundle", bundleId: "backend" })).status).toBe(201);
    expect((await prepare(s, { kind: "bundle", bundleId: "backend" })).status).toBe(429);
  });

  it("rejects an unknown bundle", async () => {
    const s = await learner("Odd Ozzy", ["Git"]);
    expect((await prepare(s, { kind: "bundle", bundleId: "nope" })).status).toBe(400);
  });
});

describe("drive qualifier", () => {
  it("uses the gap the server computes, ignoring any skills in the request", async () => {
    const s = await learner("Gap Gus", ["React", "Node.js"]);
    await verifySkill(s, "React");
    const d = await drive();
    const r = await prepare(s, { kind: "qualifier", driveId: String(d._id), skills: ["Git"] });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ kind: "qualifier", skills: ["Node.js", "SQL"], questions: 10, minutes: 10 });
  });

  it("is refused when there is no gap, when the gap is bigger than two skills, when the drive is closed, and for another college's drive", async () => {
    const all = await learner("Done Dan", ["React", "Node.js", "SQL"]);
    for (const k of ["React", "Node.js", "SQL"]) await verifySkill(all, k);
    const d = await drive();
    expect((await prepare(all, { kind: "qualifier", driveId: String(d._id) })).body.error.code).toBe("no_gap");

    const far = await learner("Far Fran", ["React"]);
    const big = await drive({ requiredSkills: ["Go", "Rust", "Kotlin"] });
    expect((await prepare(far, { kind: "qualifier", driveId: String(big._id) })).body.error.code).toBe("no_gap");

    const closed = await drive({ deadline: new Date(Date.now() - 864e5) });
    const gap = await learner("Gap Gil", ["React"]);
    expect((await prepare(gap, { kind: "qualifier", driveId: String(closed._id) })).body.error.code).toBe("deadline_passed");

    const tenantB = String((await Tenant.findOne({ name: "Demo College B" }))!._id);
    const theirs = await drive({}, tenantB);
    expect((await prepare(gap, { kind: "qualifier", driveId: String(theirs._id) })).status).toBe(404);
  });

  it("passing verifies exactly its skills and unlocks the drive", async () => {
    const s = await learner("Unlock Uma", ["React", "Node.js"]);
    await verifySkill(s, "React");
    const d = await drive();
    const p = (await prepare(s, { kind: "qualifier", driveId: String(d._id) })).body;
    await s.post(`/api/me/assessments/${p.id}/start`).send({});
    const r = await s.post(`/api/me/assessments/${p.id}/submit`).send({ answers: await answers(p.id, { "Node.js": 4, SQL: 5 }) });
    expect(r.body).toMatchObject({ status: "passed", passedSkills: ["Node.js", "SQL"], unlocked: { driveId: String(d._id) } });
    const got = await skillsOf(s);
    expect(got["Node.js"].evidences[0]).toMatchObject({ source: "drive_qualifier", refId: p.id });
    expect(got.SQL.tier).toBe("verified");
  });

  it("3 of 5 on one skill fails the qualifier and verifies only the skill that passed", async () => {
    const s = await learner("Close Cal", ["React", "Node.js"]);
    await verifySkill(s, "React");
    const d = await drive();
    const p = (await prepare(s, { kind: "qualifier", driveId: String(d._id) })).body;
    await s.post(`/api/me/assessments/${p.id}/start`).send({});
    const r = await s.post(`/api/me/assessments/${p.id}/submit`).send({ answers: await answers(p.id, { "Node.js": 3, SQL: 5 }) });
    expect(r.body).toMatchObject({ status: "failed", passedSkills: ["SQL"], unlocked: null });
  });
});
