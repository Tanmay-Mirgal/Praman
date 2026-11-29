import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app";
import { runWithTenant } from "../db/context";
import { Assessment, Profile, SkillTest, Tenant } from "../db/models";
import { seedDatabase } from "../seed/seed";
import { loginAgent, newStudent } from "./helpers";
import { startTestDb, stopTestDb } from "./testDb";

const app = createApp();
let tenantA: string;
type Student = Awaited<ReturnType<typeof newStudent>>;

beforeAll(async () => {
  await startTestDb();
  await seedDatabase({ reset: true });
  tenantA = String((await Tenant.findOne({ name: "Demo College A" }))!._id);
});
afterAll(stopTestDb);

const inTenant = <T>(fn: () => PromiseLike<T>) => runWithTenant(tenantA, async () => await fn());
const skillsOf = async (s: Student) => {
  const view = (await s.get("/api/me/profile")).body;
  return Object.fromEntries((view.skills as Array<Record<string, unknown>>).map((x) => [x.name as string, x]));
};
async function withProfile(name: string, skills: string[]) {
  const s = await newStudent(app, tenantA, name);
  await s.put("/api/me/profile/basics").send({ name, collegeEmail: `${name.toLowerCase().replace(/\s/g, "")}@college.edu`, branch: "CSE", gradYear: 2026, targetRole: "Full-Stack Developer" });
  await s.put("/api/me/profile/skills").send({ skills: skills.map((n) => ({ name: n })) });
  return s;
}

describe("skill tiers and the evidence ledger", () => {
  it("a skill nothing supports is claimed, and its status stays self_declared", async () => {
    const s = await withProfile("Plain Pam", ["Rust"]);
    expect((await skillsOf(s)).Rust).toMatchObject({ tier: "claimed", status: "self_declared", evidences: [] });
  });

  it("a passed skill test gives verified evidence with its attempt id, score and date", async () => {
    const s = await withProfile("Tested Tia", ["SQL"]);
    const test = await inTenant(() => SkillTest.create({ userId: s.id, skill: "SQL", status: "passed", correct: 9, total: 10, percent: 90, completedAt: new Date("2026-05-01T00:00:00Z"), expiresAt: new Date() }));
    const sql = (await skillsOf(s)).SQL as { tier: string; status: string; evidences: Array<Record<string, unknown>> };
    expect(sql).toMatchObject({ tier: "verified", status: "verified" });
    expect(sql.evidences[0]).toMatchObject({ source: "skill_test", refId: String(test._id), score: 90, verifiedAt: "2026-05-01T00:00:00.000Z" });
  });

  it("an officer-confirmed skill gives officer_confirmation evidence", async () => {
    const s = await withProfile("Confirmed Cy", ["Redis"]);
    const officer = await loginAgent(app, "officer.a@demo.test");
    expect((await officer.post(`/api/officer/students/${s.id}/skills/confirm`).send({ skill: "Redis", note: "Reviewed the cache layer" })).status).toBe(200);
    const redis = (await skillsOf(s)).Redis as { tier: string; evidences: Array<{ source: string; label: string }> };
    expect(redis.tier).toBe("verified");
    expect(redis.evidences[0].source).toBe("officer_confirmation");
    expect(redis.evidences[0].label).toContain("Reviewed the cache layer");
  });

  it("a passed bundle assessment verifies the skills it passed and no others", async () => {
    const s = await withProfile("Bundle Bo", ["Git", "Testing"]);
    const a = await inTenant(() => Assessment.create({ userId: s.id, kind: "bundle", bundleId: "backend", skills: ["Git", "Testing"], status: "passed", percent: 75, passedSkills: ["Git"], completedAt: new Date("2026-06-01T00:00:00Z") }));
    const got = await skillsOf(s);
    expect(got.Git).toMatchObject({ tier: "verified", evidences: [expect.objectContaining({ source: "bundle_assessment", refId: String(a._id), score: 75 })] });
    expect(got.Testing).toMatchObject({ tier: "claimed" });
  });

  it("a failed or violated assessment gives no evidence", async () => {
    const s = await withProfile("Failed Fay", ["Git"]);
    await inTenant(() => Assessment.create({ userId: s.id, kind: "bundle", skills: ["Git"], status: "failed", percent: 30, passedSkills: [], completedAt: new Date() }));
    await inTenant(() => Assessment.create({ userId: s.id, kind: "qualifier", skills: ["Git"], status: "violated", passedSkills: ["Git"], completedAt: new Date() }));
    expect((await skillsOf(s)).Git).toMatchObject({ tier: "claimed" });
  });

  it("a GitHub project whose repo analysis detected the skill gives project_backed; a typed project does not", async () => {
    const s = await withProfile("Repo Rae", ["React", "Docker"]);
    await inTenant(async () => {
      const p = await Profile.findOne({ userId: s.id });
      p!.projects.push({ title: "Workspace", description: "", contribution: "", skills: ["React"], link: "", origin: "github", repo: { fullName: "rae/workspace", url: "https://github.com/rae/workspace", detectedSkills: ["React", "TypeScript"] } } as never);
      p!.projects.push({ title: "Typed only", description: "", contribution: "", skills: ["Docker"], link: "", origin: "manual" } as never);
      await p!.save();
    });
    const got = await skillsOf(s);
    expect(got.React).toMatchObject({ tier: "project_backed", status: "evidence_linked" });
    expect((got.React as { evidences: Array<Record<string, unknown>> }).evidences[0]).toMatchObject({ source: "github_project", tier: "project_backed" });
    expect(got.Docker).toMatchObject({ tier: "claimed", status: "evidence_linked" }); // the old status is untouched; only the tier is stricter
  });

  it("tier and status never disagree about verified, and readiness counts project-backed core skills", async () => {
    const s = await withProfile("Mixed Max", ["SQL", "Git", "React", "Node.js"]);
    await inTenant(() => SkillTest.create({ userId: s.id, skill: "SQL", status: "passed", correct: 9, total: 10, percent: 90, completedAt: new Date(), expiresAt: new Date() }));
    await inTenant(async () => {
      const p = await Profile.findOne({ userId: s.id });
      p!.projects.push({ title: "W", description: "", contribution: "", skills: ["React"], link: "", origin: "github", repo: { fullName: "m/w", url: "https://github.com/m/w", detectedSkills: ["React"] } } as never);
      await p!.save();
    });
    const view = (await s.get("/api/me/profile")).body;
    for (const sk of view.skills as Array<{ tier: string; status: string }>) expect(sk.tier === "verified").toBe(sk.status === "verified");
    expect(view.readiness).toMatchObject({ verified: 1, projectBacked: 1 });
  });

  it("the public proof link still lists only verified skills", async () => {
    const s = await withProfile("Public Pia", ["SQL", "React"]);
    await inTenant(() => SkillTest.create({ userId: s.id, skill: "SQL", status: "passed", correct: 9, total: 10, percent: 90, completedAt: new Date(), expiresAt: new Date() }));
    const { token } = (await s.post("/api/me/share").send({})).body;
    const pub = await (await import("supertest")).default(app).get(`/api/public/profile/${token}`);
    expect(pub.body.verifiedSkills.map((x: { name: string }) => x.name)).toEqual(["SQL"]);
  });

  it("another college's officer cannot read this student's skills or evidence", async () => {
    const s = await withProfile("Private Pat", ["SQL"]);
    const other = await loginAgent(app, "officer.b@demo.test");
    expect((await other.get(`/api/officer/students/${s.id}`)).status).toBe(404);
    const mine = await loginAgent(app, "officer.a@demo.test");
    const view = (await mine.get(`/api/officer/students/${s.id}`)).body;
    expect(view.skills[0]).toHaveProperty("tier");
  });
});
