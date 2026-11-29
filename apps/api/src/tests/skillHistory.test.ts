import { describe, expect, it } from "vitest";
import request from "supertest";
import { SkillTest } from "../db/models";
import { signPayload } from "../util/sign";
import { loginAgent } from "./helpers";
import { useMockHarness } from "./aimockHarness";

const h = useMockHarness();
const DAY = 864e5;
const tick = () => new Promise((r) => setTimeout(r, 15));
async function learner(name: string, skills = ["Redis", "Git"], tenantB = false) {
  const s = tenantB ? await h.studentB(name) : await h.student(name);
  await s.put("/api/me/profile/basics").send({ name, collegeEmail: `${name.toLowerCase().replace(/[^a-z]/g, "")}@college.edu`, branch: "CSE", gradYear: 2026, targetRole: "Backend Developer" });
  await s.put("/api/me/profile/skills").send({ skills: skills.map((n) => ({ name: n })) });
  return s;
}
type S = Awaited<ReturnType<typeof learner>>;
const pass = (s: S, skill: string, days: number) => h.inTenant(() => SkillTest.create({ userId: s.id, skill, status: "passed", correct: 9, total: 10, percent: 90, completedAt: new Date(Date.now() - days * DAY), expiresAt: new Date() }));
const history = async (s: S, skill: string) => (await s.get(`/api/me/skills/${encodeURIComponent(skill)}/history`)).body.events as Array<{ at: string; action: string; label: string }>;

describe("per-skill history", () => {
  it("lists a test pass, its expiry, the refresh and a sign-off request and decision, oldest first", async () => {
    const s = await learner("Hist Hal");
    await pass(s, "Redis", 400);
    await pass(s, "Redis", 1);
    await s.get("/api/me/skills/refresh-plan");
    expect((await s.post("/api/me/signoffs").send({ skill: "Redis", note: "capstone" })).status).toBe(201);
    await tick();
    const id = (await s.get("/api/me/signoffs")).body.signoffs[0].id;
    const o = await loginAgent(h.app, "officer.a@demo.test");
    await o.post(`/api/officer/signoffs/${id}/decide`).send({ decision: "decline", note: "Show a repo" });
    const ev = await history(s, "Redis");
    expect(ev.map((e) => e.action)).toEqual(["proof_added", "proof_expired", "proof_added", "signoff_requested", "signoff_declined"]);
    expect(ev.map((e) => e.at)).toEqual([...ev.map((e) => e.at)].sort());
    expect(ev[0].label).toMatch(/skill test/i);
  });

  it("an officer confirmation and its removal both show up", async () => {
    const s = await learner("Confirm Cy");
    const o = await loginAgent(h.app, "officer.a@demo.test");
    await o.post(`/api/officer/students/${s.id}/skills/confirm`).send({ skill: "Git" });
    await tick();
    await o.delete(`/api/officer/students/${s.id}/skills/confirm`).send({ skill: "Git" });
    expect((await history(s, "Git")).map((e) => e.action)).toEqual(["confirmed", "confirmation_removed"]);
  });

  it("shows nothing from other students or colleges, and nothing about planned sessions", async () => {
    const a = await learner("Mine Mia");
    const other = await learner("Other Ola");
    const outsider = await learner("Outsider Ola", ["Redis"], true);
    await pass(other, "Redis", 3);
    await pass(outsider, "Redis", 3);
    const o = await loginAgent(h.app, "officer.a@demo.test");
    await o.post("/api/officer/interventions").send({ skill: "Redis", studentIds: [a.id, other.id], plannedFor: new Date(Date.now() + DAY).toISOString() });
    expect(await history(a, "Redis")).toEqual([]);
    const mine = await history(other, "Redis");
    expect(mine.map((e) => e.action)).toEqual(["proof_added"]);
    expect(JSON.stringify(mine)).not.toMatch(/intervention|session/i);
  });

  it("a skill with no history, or one the student does not list, is an empty list", async () => {
    const s = await learner("Empty Eve");
    expect(await history(s, "Git")).toEqual([]);
    expect(await history(s, "Haskell")).toEqual([]);
  });

  it("officers cannot call it", async () => {
    const o = await loginAgent(h.app, "officer.a@demo.test");
    expect((await o.get("/api/me/skills/Git/history")).status).toBe(403);
  });
});

describe("public proof link control", () => {
  async function verified(name: string) {
    const s = await learner(name, ["Redis", "Git"]);
    await pass(s, "Redis", 3);
    await pass(s, "Git", 3);
    return s;
  }
  const names = (r: { body: { verifiedSkills: Array<{ name: string }> } }) => r.body.verifiedSkills.map((x) => x.name).sort();

  it("a link can show only the skills the student picked", async () => {
    const s = await verified("Pick Pip");
    const { token } = (await s.post("/api/me/share").send({ skills: ["Git"] })).body;
    const pub = await request(h.app).get(`/api/public/profile/${token}`);
    expect(names(pub)).toEqual(["Git"]);
    expect(pub.body.unverifiedCount).toBeNull(); // no hint about what else the student has
    const all = (await s.post("/api/me/share").send({})).body.token;
    expect(names(await request(h.app).get(`/api/public/profile/${all}`))).toEqual(["Git", "Redis"]);
  });

  it("revoking kills every earlier link, and a link made afterwards works", async () => {
    const s = await verified("Revoke Rae");
    const old = (await s.post("/api/me/share").send({})).body.token;
    expect((await request(h.app).get(`/api/public/profile/${old}`)).status).toBe(200);
    expect((await s.del("/api/me/share")).status).toBe(200);
    const gone = await request(h.app).get(`/api/public/profile/${old}`);
    expect(gone.status).toBe(410);
    expect(gone.body.error.code).toBe("link_revoked");
    await tick();
    const fresh = (await s.post("/api/me/share").send({})).body.token;
    expect((await request(h.app).get(`/api/public/profile/${fresh}`)).status).toBe(200);
    expect((await request(h.app).get(`/api/public/profile/${old}`)).status).toBe(410);
  });

  it("links made before revocation existed (no issue time) still work until revoked", async () => {
    const s = await verified("Legacy Lou");
    const tenant = (await s.get("/api/auth/me")).body.tenant.id as string;
    const p = { u: s.id, t: tenant, exp: Date.now() + 10 * DAY };
    const token = `${Buffer.from(JSON.stringify(p)).toString("base64url")}.${signPayload(p)}`;
    expect((await request(h.app).get(`/api/public/profile/${token}`)).status).toBe(200);
    await s.del("/api/me/share");
    expect((await request(h.app).get(`/api/public/profile/${token}`)).status).toBe(410);
  });

  it("only a student can revoke or pick skills", async () => {
    const o = await loginAgent(h.app, "officer.a@demo.test");
    expect((await o.del("/api/me/share")).status).toBe(403);
  });
});
