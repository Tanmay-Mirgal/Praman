import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../app";
import { Tenant, User } from "../db/models";
import { runWithTenant } from "../db/context";
import { seedDatabase } from "../seed/seed";
import { studentCookie } from "./helpers";
import { startTestDb, stopTestDb } from "./testDb";

const app = createApp();
let tenantA: string;
let officer: ReturnType<typeof request.agent>;
let mentor: ReturnType<typeof request.agent>;
let weak: { id: string; tenantId: string; name: string };

beforeAll(async () => {
  await startTestDb();
  await seedDatabase({ studentsPerTenant: 20, reset: true });
  tenantA = String((await Tenant.findOne({ name: "Demo College A" }))!._id);
  await runWithTenant(tenantA, async () => {
    const u = await User.create({ role: "student", name: "Weak Profile", cgpa: 5.2, backlogs: 3, branch: "CSE", gender: "female", category: "sc", batchYear: 2026 });
    weak = { id: String(u._id), tenantId: tenantA, name: "Weak Profile" };
  });
  officer = request.agent(app);
  await officer.post("/api/auth/login").send({ email: "officer.a@demo.test", password: "demo1234" });
  mentor = request.agent(app);
  await mentor.post("/api/auth/login").send({ email: "mentor.a@demo.test", password: "demo1234" });
});
afterAll(stopTestDb);

describe("predictive at-risk with human review", () => {
  it("forecasts the batch from previous-batch outcomes, with explainable factors and no protected features", async () => {
    const r = await officer.get("/api/predict/batch");
    expect(r.status).toBe(200);
    expect(r.body.model.trainedOn).toBeGreaterThan(50);
    expect(r.body.model.excluded).toEqual(expect.arrayContaining(["gender", "category"]));
    expect(r.body.batch.likelyPlacementRate).toBeGreaterThan(0);
    const me = r.body.students.find((s: { name: string }) => s.name === "Weak Profile");
    expect(me.atRisk).toBe(true);
    expect(me.factors.length).toBeGreaterThan(0);
    expect(me.status).toBe("none");
    // alumni are never scored
    expect(r.body.students.some((s: { name: string }) => s.name.startsWith("Alumnus"))).toBe(false);
  });

  it("student sees nothing until an officer confirms; confirming assigns a mentor and unlocks a support plan", async () => {
    const as = (u: typeof weak) => request(app).get("/api/me/support-plan").set("Cookie", studentCookie(u));
    expect((await as(weak)).body.plan).toBeNull();

    expect((await officer.post("/api/predict/flag").send({ userIds: [weak.id] })).body.created).toBe(1);
    expect((await as(weak)).body.plan).toBeNull(); // suggestion alone changes nothing

    const pending = (await officer.get("/api/approvals?status=pending")).body.items.find((i: { kind: string; refId: string }) => i.kind === "at_risk_review" && i.refId === weak.id);
    expect(pending).toBeTruthy();
    expect((await mentor.post(`/api/approvals/${pending._id}/decide`).send({ approve: true })).status).toBe(404); // mentors cannot decide this

    expect((await officer.post(`/api/approvals/${pending._id}/decide`).send({ approve: true })).status).toBe(200);
    const plan = (await as(weak)).body.plan;
    expect(plan.steps.length).toBeGreaterThan(1);
    expect(JSON.stringify(plan)).not.toMatch(/probab|risk score/i);

    const mine = await mentor.get("/api/mentor/support-students");
    expect(mine.body.students.some((s: { name: string }) => s.name === "Weak Profile")).toBe(true);

    const audit = await officer.get("/api/audit?prefix=at_risk.&limit=10");
    expect(audit.body.items.length).toBeGreaterThan(0);
    expect((await officer.get("/api/audit/verify")).body.valid).toBe(true);
  });

  it("a dismissed suggestion never labels the student", async () => {
    await runWithTenant(tenantA, async () => {
      await User.create({ role: "student", name: "Dismiss Me", cgpa: 5.0, backlogs: 2, branch: "IT", gender: "male", category: "obc", batchYear: 2026 });
    });
    const list = (await officer.get("/api/predict/batch")).body.students;
    const dm = list.find((s: { name: string }) => s.name === "Dismiss Me");
    await officer.post("/api/predict/flag").send({ userIds: [dm.id] });
    const item = (await officer.get("/api/approvals?status=pending")).body.items.find((i: { refId: string }) => i.refId === dm.id);
    await officer.post(`/api/approvals/${item._id}/decide`).send({ approve: false, note: "Already coached" });
    const again = (await officer.get("/api/predict/batch")).body.students.find((s: { name: string }) => s.name === "Dismiss Me");
    expect(again.status).toBe("dismissed");
    const u = await runWithTenant(tenantA, async () => User.findById(dm.id).lean());
    expect(u?.atRiskConfirmedAt).toBeUndefined();
  });
});
