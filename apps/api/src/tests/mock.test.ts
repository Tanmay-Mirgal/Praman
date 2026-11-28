import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app";
import { Tenant } from "../db/models";
import { seedDatabase } from "../seed/seed";
import { newStudent } from "./helpers";
import { startTestDb, stopTestDb } from "./testDb";

const app = createApp();
let tenantA: string;

beforeAll(async () => {
  await startTestDb();
  await seedDatabase({ reset: true });
  tenantA = String((await Tenant.findOne({ name: "Demo College A" }))!._id);
});
afterAll(stopTestDb);

describe("practice assessments", () => {
  it("runs the rounds, labels AI feedback, gives a next task, and feeds the roadmap but never eligibility", async () => {
    const s = await newStudent(app, tenantA, "Practice Pam");
    await s.put("/api/me/profile/basics").send({ name: "Practice Pam", collegeEmail: "pam@college.edu", branch: "CSE", gradYear: 2026, targetRole: "Backend Developer" });
    expect((await s.get("/api/me/practice")).body.latest).toBeNull();

    const drivesBefore = (await s.get("/api/me/drives")).body.drives.map((d: { eligibility: { verdict: string } }) => d.eligibility.verdict);

    const start = await s.post("/api/mock/start").send({});
    expect(start.status).toBe(201);
    const a = start.body.attempt;
    expect(a.roleTitle).toBe("Backend Developer");
    expect(a.aptitude).toHaveLength(30);
    expect(JSON.stringify(a)).not.toContain("answerIndex");

    expect((await s.post(`/api/mock/attempts/${a.id}/aptitude`).send({ answers: a.aptitude.map(() => 0) })).body.total).toBe(30);
    expect((await s.post(`/api/mock/attempts/${a.id}/machine`).send({ results: a.machine.map((m: { id: string }) => ({ problemId: m.id, passed: 0 })) })).status).toBe(200);
    const iv = await s.post(`/api/mock/attempts/${a.id}/interview/start`).send({});
    expect(iv.body.questions.length).toBeGreaterThan(0);
    const done = await s.post(`/api/mock/attempts/${a.id}/interview`).send({ answers: iv.body.questions.map(() => "I would explain the trade-off with an example from my project and test it.") });
    expect(done.status).toBe(200);

    const practice = (await s.get("/api/me/practice")).body.latest;
    expect(practice.feedbackLabel).toContain("AI-generated");
    expect(practice.nextTask.length).toBeGreaterThan(10);
    expect(practice.weakTopics.length).toBeGreaterThan(0);

    // practice never changes a drive verdict
    const drivesAfter = (await s.get("/api/me/drives")).body.drives.map((d: { eligibility: { verdict: string } }) => d.eligibility.verdict);
    expect(drivesAfter).toEqual(drivesBefore);

    // the roadmap picks up the weak topic
    await s.post("/api/me/onboarding/step").send({ step: 2 });
    const rm = (await s.post("/api/me/roadmap/generate").send({})).body.roadmap;
    expect(rm.milestones.some((m: { evidenceUsed: string[] }) => m.evidenceUsed.some((e) => e.includes("Mock attempt")))).toBe(true);
  });
});
