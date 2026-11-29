import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app";
import { runWithTenant } from "../db/context";
import { AuditLog, Profile, Tenant } from "../db/models";
import { seedDatabase } from "../seed/seed";
import { loginAgent, newStudent } from "./helpers";
import { startTestDb, stopTestDb } from "./testDb";

const app = createApp();
let tenantA: string;
let tenantB: string;
type Student = Awaited<ReturnType<typeof newStudent>>;

beforeAll(async () => {
  await startTestDb();
  await seedDatabase({ reset: true });
  tenantA = String((await Tenant.findOne({ name: "Demo College A" }))!._id);
  tenantB = String((await Tenant.findOne({ name: "Demo College B" }))!._id);
});
afterAll(stopTestDb);

const inTenant = <T>(id: string, fn: () => PromiseLike<T>) => runWithTenant(id, async () => await fn());
async function student(tenant: string, name: string, skills: string[]) {
  const s = await newStudent(app, tenant, name);
  await s.put("/api/me/profile/basics").send({ name, collegeEmail: `${name.toLowerCase().replace(/\s/g, "")}@college.edu`, branch: "CSE", gradYear: 2026, targetRole: "Backend Developer" });
  await s.put("/api/me/profile/skills").send({ skills: skills.map((n) => ({ name: n })) });
  return s;
}
const tier = async (s: Student, name: string) => ((await s.get("/api/me/profile")).body.skills as Array<{ name: string; tier: string; status: string }>).find((x) => x.name === name)!;
const confirmations = (id: string) => inTenant(tenantA, async () => (await Profile.findOne({ userId: id }))!.confirmations.length);

describe("officer sign-off requests", () => {
  it("a student requests sign-off for a skill they list, and sees it pending", async () => {
    const s = await student(tenantA, "Ask Ada", ["Redis"]);
    const r = await s.post("/api/me/signoffs").send({ skill: "Redis", note: "Built a cache layer in my capstone" });
    expect(r.status).toBe(201);
    expect(r.body.signoff).toMatchObject({ skill: "Redis", status: "pending", note: "Built a cache layer in my capstone" });
    expect((await s.get("/api/me/signoffs")).body.signoffs).toHaveLength(1);
  });

  it("a skill the student does not list cannot be requested", async () => {
    const s = await student(tenantA, "Nolist Nia", ["Redis"]);
    expect((await s.post("/api/me/signoffs").send({ skill: "Haskell" })).status).toBe(404);
  });

  it("a second pending request for the same skill is 409", async () => {
    const s = await student(tenantA, "Twice Tia", ["Redis"]);
    expect((await s.post("/api/me/signoffs").send({ skill: "Redis" })).status).toBe(201);
    expect((await s.post("/api/me/signoffs").send({ skill: "redis" })).status).toBe(409);
  });

  it("approve verifies the skill, writes one confirmation and an audit entry tagged with the skill", async () => {
    const s = await student(tenantA, "Approve Abe", ["Redis"]);
    const id = (await s.post("/api/me/signoffs").send({ skill: "Redis" })).body.signoff.id;
    const officer = await loginAgent(app, "officer.a@demo.test");
    expect((await officer.get("/api/officer/signoffs?status=pending")).body.signoffs.some((x: { id: string }) => x.id === id)).toBe(true);
    const d = await officer.post(`/api/officer/signoffs/${id}/decide`).send({ decision: "approve", note: "Reviewed the repo" });
    expect(d.status).toBe(200);
    expect(d.body.signoff.status).toBe("approved");
    expect(await tier(s, "Redis")).toMatchObject({ tier: "verified", status: "verified" });
    expect(await confirmations(s.id)).toBe(1);
    const log = await inTenant(tenantA, () => AuditLog.find({ action: "skill.confirmed", "payload.studentId": s.id }).lean());
    expect(log).toHaveLength(1);
    expect(log[0].payload).toMatchObject({ subject: "skill:redis" });
  });

  it("deciding twice is 409 and adds no second confirmation", async () => {
    const s = await student(tenantA, "Double Dee", ["Redis"]);
    const id = (await s.post("/api/me/signoffs").send({ skill: "Redis" })).body.signoff.id;
    const officer = await loginAgent(app, "officer.a@demo.test");
    expect((await officer.post(`/api/officer/signoffs/${id}/decide`).send({ decision: "approve" })).status).toBe(200);
    expect((await officer.post(`/api/officer/signoffs/${id}/decide`).send({ decision: "approve" })).status).toBe(409);
    expect((await officer.post(`/api/officer/signoffs/${id}/decide`).send({ decision: "decline" })).status).toBe(409);
    expect(await confirmations(s.id)).toBe(1);
  });

  it("decline keeps the skill unverified and the student sees the officer's note", async () => {
    const s = await student(tenantA, "Decline Dan", ["Redis"]);
    const id = (await s.post("/api/me/signoffs").send({ skill: "Redis" })).body.signoff.id;
    const officer = await loginAgent(app, "officer.a@demo.test");
    expect((await officer.post(`/api/officer/signoffs/${id}/decide`).send({ decision: "decline", note: "Show a working project first" })).status).toBe(200);
    expect(await tier(s, "Redis")).toMatchObject({ tier: "claimed" });
    expect((await s.get("/api/me/signoffs")).body.signoffs[0]).toMatchObject({ status: "declined", decisionNote: "Show a working project first" });
    // a declined request does not block asking again
    expect((await s.post("/api/me/signoffs").send({ skill: "Redis" })).status).toBe(201);
  });

  it("a student can withdraw a pending request but not someone else's", async () => {
    const s = await student(tenantA, "Withdraw Wes", ["Redis"]);
    const other = await student(tenantA, "Other Oli", ["Redis"]);
    const id = (await s.post("/api/me/signoffs").send({ skill: "Redis" })).body.signoff.id;
    expect((await other.del(`/api/me/signoffs/${id}`)).status).toBe(404);
    expect((await s.del(`/api/me/signoffs/${id}`)).status).toBe(200);
    const officer = await loginAgent(app, "officer.a@demo.test");
    expect((await officer.post(`/api/officer/signoffs/${id}/decide`).send({ decision: "approve" })).status).toBe(409);
  });

  it("students cannot read the queue or decide", async () => {
    const s = await student(tenantA, "Sneak Sid", ["Redis"]);
    const id = (await s.post("/api/me/signoffs").send({ skill: "Redis" })).body.signoff.id;
    expect((await s.get("/api/officer/signoffs")).status).toBe(403);
    expect((await s.post(`/api/officer/signoffs/${id}/decide`).send({ decision: "approve" })).status).toBe(403);
  });

  it("another college's officer cannot see or decide the request", async () => {
    const s = await student(tenantA, "Iso Ivy", ["Redis"]);
    const id = (await s.post("/api/me/signoffs").send({ skill: "Redis" })).body.signoff.id;
    const officerB = await loginAgent(app, "officer.b@demo.test");
    expect((await officerB.get("/api/officer/signoffs?status=pending")).body.signoffs.some((x: { id: string }) => x.id === id)).toBe(false);
    expect((await officerB.post(`/api/officer/signoffs/${id}/decide`).send({ decision: "approve" })).status).toBe(404);
    const sB = await student(tenantB, "Iso Ian", ["Redis"]);
    expect((await sB.get("/api/me/signoffs")).body.signoffs).toEqual([]);
  });
});
