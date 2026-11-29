import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../app";
import { runWithTenant } from "../db/context";
import { AuditLog, SkillTest, Tenant } from "../db/models";
import { seedDatabase } from "../seed/seed";
import { loginAgent, newStudent } from "./helpers";
import { startTestDb, stopTestDb } from "./testDb";

const app = createApp();
let tenantA: string;
let tenantB: string;
const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY);

beforeAll(async () => {
  await startTestDb();
  await seedDatabase({ reset: true });
  tenantA = String((await Tenant.findOne({ name: "Demo College A" }))!._id);
  tenantB = String((await Tenant.findOne({ name: "Demo College B" }))!._id);
});
afterAll(stopTestDb);

const inTenant = <T>(id: string, fn: () => PromiseLike<T>) => runWithTenant(id, async () => await fn());
async function withSkills(tenant: string, name: string, skills: string[]) {
  const s = await newStudent(app, tenant, name);
  await s.put("/api/me/profile/basics").send({ name, collegeEmail: `${name.toLowerCase().replace(/\s/g, "")}@college.edu`, branch: "CSE", gradYear: 2026, targetRole: "Backend Developer" });
  await s.put("/api/me/profile/skills").send({ skills: skills.map((n) => ({ name: n })) });
  return s;
}
const passTest = (tenant: string, userId: string, skill: string, days: number) =>
  inTenant(tenant, () => SkillTest.create({ userId, skill, status: "passed", correct: 9, total: 10, percent: 90, completedAt: ago(days), expiresAt: new Date() }));
type SkillRow = { name: string; proof: { expiresAt: string | null } } & Record<string, unknown>;
const skill = async (s: Awaited<ReturnType<typeof newStudent>>, name: string) => ((await s.get("/api/me/profile")).body.skills as SkillRow[]).find((x) => x.name === name)!;

describe("proof expiry", () => {
  it("a year-old proof makes the skill expired and no longer verified", async () => {
    const s = await withSkills(tenantA, "Old Ola", ["SQL", "Git"]);
    await passTest(tenantA, s.id, "SQL", 400);
    await passTest(tenantA, s.id, "Git", 10);
    expect(await skill(s, "SQL")).toMatchObject({ status: "self_declared", tier: "claimed", proof: { state: "expired" } });
    expect((await skill(s, "SQL")).proof.expiresAt).toBeTruthy();
    expect(await skill(s, "Git")).toMatchObject({ status: "verified", tier: "verified", proof: { state: "current" } });
  });

  it("an expired skill no longer counts toward readiness", async () => {
    const s = await withSkills(tenantA, "Ready Rhea", ["SQL"]);
    await passTest(tenantA, s.id, "SQL", 10);
    const before = (await s.get("/api/me/profile")).body.readiness.verified;
    await inTenant(tenantA, () => SkillTest.updateMany({ userId: s.id }, { completedAt: ago(400) }));
    expect((await s.get("/api/me/profile")).body.readiness.verified).toBe(before - 1);
  });

  it("refresh-plan lists expired and expiring skills with a route, and groups skills of one bundle", async () => {
    const s = await withSkills(tenantA, "Plan Pia", ["SQL", "MongoDB", "Docker", "Redis"]);
    await passTest(tenantA, s.id, "SQL", 400);
    await passTest(tenantA, s.id, "MongoDB", 345);
    await passTest(tenantA, s.id, "Docker", 100);
    const plan = (await s.get("/api/me/skills/refresh-plan")).body.items as Array<{ skill: string; state: string; route: { kind: string; id: string } }>;
    expect(plan.map((p) => [p.skill, p.state]).sort()).toEqual([["MongoDB", "expiring"], ["SQL", "expired"]]);
    expect(plan.every((p) => p.route.kind === "bundle" && p.route.id === "databases")).toBe(true);
  });

  it("a lone expired skill points at a single-skill test, and a fresh test clears it", async () => {
    const s = await withSkills(tenantA, "Solo Sol", ["Docker"]);
    await passTest(tenantA, s.id, "Docker", 500);
    const plan = (await s.get("/api/me/skills/refresh-plan")).body.items;
    expect(plan).toEqual([expect.objectContaining({ skill: "Docker", state: "expired", route: { kind: "skill_test", id: "Docker" } })]);
    await passTest(tenantA, s.id, "Docker", 1);
    expect((await s.get("/api/me/skills/refresh-plan")).body.items).toEqual([]);
    expect(await skill(s, "Docker")).toMatchObject({ status: "verified", proof: { state: "current" } });
  });

  it("writes one audit entry per skill when it becomes expired, not one per read", async () => {
    const s = await withSkills(tenantA, "Audit Abe", ["SQL"]);
    await passTest(tenantA, s.id, "SQL", 400);
    await s.get("/api/me/skills/refresh-plan");
    await s.get("/api/me/skills/refresh-plan");
    const rows = await inTenant(tenantA, () => AuditLog.find({ action: "skill.expired", actor: s.id }).lean());
    expect(rows).toHaveLength(1);
    expect(rows[0].payload).toMatchObject({ subject: "skill:sql", skill: "SQL" });
  });

  it("untimed proof (an officer confirmation) never expires", async () => {
    const s = await withSkills(tenantA, "Forever Fay", ["Redis"]);
    const officer = await loginAgent(app, "officer.a@demo.test");
    await officer.post(`/api/officer/students/${s.id}/skills/confirm`).send({ skill: "Redis" });
    expect((await s.get("/api/me/skills/refresh-plan")).body.items).toEqual([]);
    expect(await skill(s, "Redis")).toMatchObject({ status: "verified" });
  });

  it("the public proof link omits an expired skill", async () => {
    const s = await withSkills(tenantA, "Public Pat", ["SQL", "Git"]);
    await passTest(tenantA, s.id, "SQL", 400);
    await passTest(tenantA, s.id, "Git", 5);
    const { token } = (await s.post("/api/me/share").send({})).body;
    const pub = await request(app).get(`/api/public/profile/${token}`);
    expect(pub.body.verifiedSkills.map((x: { name: string }) => x.name)).toEqual(["Git"]);
  });

  it("another college's student sees only their own plan", async () => {
    const a = await withSkills(tenantA, "Tenant Tom", ["SQL"]);
    await passTest(tenantA, a.id, "SQL", 400);
    const b = await withSkills(tenantB, "Tenant Una", ["SQL"]);
    expect((await b.get("/api/me/skills/refresh-plan")).body.items).toEqual([]);
    expect((await a.get("/api/me/skills/refresh-plan")).body.items).toHaveLength(1);
  });
});
