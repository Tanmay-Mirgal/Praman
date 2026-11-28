import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../app";
import { Decision, RuleSet, Tenant, User } from "../db/models";
import { runWithTenant } from "../db/context";
import { setOctokitFactory } from "../modules/github/octokit";
import { seedDatabase } from "../seed/seed";
import { mockOctokit, studentCookie } from "./helpers";
import { startTestDb, stopTestDb } from "./testDb";

const app = createApp();
let tenantA: string;
let student: { id: string; tenantId: string; name: string };
let cookie: string;
let tsSkillId: string;
let firstDecisionId: string;

const agents: Record<string, ReturnType<typeof request.agent>> = {};
async function login(key: string, email: string) {
  const a = request.agent(app);
  expect((await a.post("/api/auth/login").send({ email, password: "demo1234" })).status).toBe(200);
  agents[key] = a;
}

beforeAll(async () => {
  await startTestDb();
  await seedDatabase({ studentsPerTenant: 12, reset: true });
  tenantA = String((await Tenant.findOne({ name: "Demo College A" }))!._id);
  await runWithTenant(tenantA, async () => {
    const u = await User.create({ role: "student", name: "Demo Student", githubLogin: "octo", githubId: 9001, cgpa: 6.0, backlogs: 0, branch: "CSE", gender: "female" });
    student = { id: String(u._id), tenantId: tenantA, name: u.name };
  });
  cookie = studentCookie(student);
  setOctokitFactory(() => mockOctokit("octo"));
  await login("officerA", "officer.a@demo.test");
  await login("mentorA", "mentor.a@demo.test");
  await login("recruiterA", "recruiter.a@demo.test");
  await login("officerB", "officer.b@demo.test");
});
afterAll(async () => {
  setOctokitFactory(null);
  await stopTestDb();
});

const as = (method: "get" | "post", url: string) => request(app)[method](url).set("Cookie", cookie);

describe("demo script (acceptance)", () => {
  it("1+2. consent -> import: skills evidence_linked with commit links; fork rejected", async () => {
    expect((await as("post", "/api/github/import").send({})).body.error.code).toBe("consent_required");
    expect((await as("post", "/api/consent/grant").send({})).status).toBe(200);
    const imp = await as("post", "/api/github/import").send({});
    expect(imp.status).toBe(200);
    expect(imp.body.repos.find((r: { repo: string }) => r.repo.endsWith("forked-lib")).message).toBe("Rejected: 0 commits authored by you.");

    const skills = (await as("get", "/api/me/skills")).body.skills as Array<{ id: string; label: string; state: string; evidence: Array<{ commitUrl: string }> }>;
    const ts = skills.find((s) => s.label === "TypeScript")!;
    expect(ts.state).toBe("evidence_linked");
    expect(ts.evidence[0].commitUrl).toMatch(/github\.com\/octo\/my-api\/commit\/a{40}/);
    tsSkillId = ts.id;
  });

  it("3. viva: 5 questions, answers graded with quoted lines -> passed_pending_review", async () => {
    const start = await as("post", "/api/viva/start").send({ studentSkillId: tsSkillId });
    expect(start.status).toBe(201);
    const viva = start.body.viva;
    expect(viva.questions).toHaveLength(5);

    const long = "This handler checks the query first and returns early, which avoids work. If the check changed, the 400 branch would run instead, so callers would see an error response instead of ok. ".repeat(1);
    const done = await as("post", `/api/viva/${viva._id}/answer`).send({
      answers: viva.questions.map((q: { id: string }) => ({ questionId: q.id, text: long })),
    });
    expect(done.status).toBe(200);
    expect(done.body.viva.status).toBe("passed_pending_review");
    for (const g of done.body.viva.grades) {
      expect(g.quoteValid).toBe(true);
      expect(g.quotes.length).toBeGreaterThan(0);
      expect(viva.snippets[0].text).toContain(g.quotes[0]);
    }
    // cannot answer twice
    expect((await as("post", `/api/viva/${viva._id}/answer`).send({ answers: [] })).status).toBe(400);
  });

  it("4. mentor approves -> verified, appears in resume PDF and recruiter search", async () => {
    const pending = (await agents.mentorA.get("/api/approvals?status=pending")).body.items as Array<{ _id: string; kind: string }>;
    const item = pending.find((i) => i.kind === "viva_grade")!;
    expect(item).toBeTruthy();
    const decided = await agents.mentorA.post(`/api/approvals/${item._id}/decide`).send({ approve: true, note: "Looks good" });
    expect(decided.status).toBe(200);

    const skills = (await as("get", "/api/me/skills")).body.skills as Array<{ label: string; state: string }>;
    expect(skills.find((s) => s.label === "TypeScript")!.state).toBe("verified");

    const pdf = await as("get", "/api/resume").buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("end", () => cb(null, Buffer.concat(chunks)));
    });
    expect(pdf.headers["content-type"]).toBe("application/pdf");
    expect((pdf.body as Buffer).subarray(0, 4).toString()).toBe("%PDF");

    const search = await agents.recruiterA.get("/api/recruiter/search?skill=typescript");
    const hit = search.body.results.find((r: { student: { name: string } }) => r.student.name === "Demo Student");
    expect(hit.reason).toMatch(/^Verified on \d{4}-\d{2}-\d{2} via viva approved by Mentor A/);
    expect(hit.evidence[0].commitSha).toBe("a".repeat(40));
    // an unverified (merely linked) skill is never visible to recruiters
    const express = await agents.recruiterA.get("/api/recruiter/search?skill=Express");
    expect(express.body.results.some((r: { student: { name: string } }) => r.student.name === "Demo Student")).toBe(false);
  });

  it("5. simulator shows flips + fairness without writing; publish creates v2", async () => {
    const before = await runWithTenant(tenantA, async () => await RuleSet.countDocuments());
    const draft = {
      rules: [
        { id: "r1", type: "min_cgpa", value: 5, label: "CGPA >= 5" },
        { id: "r2", type: "max_backlogs", value: 0, label: "No active backlogs" },
      ],
    };
    const sim = await agents.officerA.post("/api/rules/simulate").send({ definition: draft });
    expect(sim.status).toBe(200);
    expect(sim.body.flips.some((f: { name: string; direction: string }) => f.name === "Demo Student" && f.direction === "gained")).toBe(true);
    expect(sim.body.fairness.gender.length).toBeGreaterThan(0);
    expect(sim.body.fairness.gender.some((g: { warning?: string }) => g.warning)).toBe(true);
    expect(await runWithTenant(tenantA, async () => await RuleSet.countDocuments())).toBe(before);

    // student sees "not eligible" under v1 (CGPA 6.0 < 7.0)
    const d1 = (await as("get", "/api/me/drives")).body.drives[0];
    expect(d1.decision.eligible).toBe(false);
    expect(d1.decision.ruleVersion).toBe(1);
    firstDecisionId = d1.decision.id;

    const pub = await agents.officerA.post("/api/rules/publish").send({
      definition: { rules: [{ id: "r1", type: "min_cgpa", value: 8, label: "CGPA >= 8" }, draft.rules[1]] },
    });
    expect(pub.status).toBe(201);
    expect(pub.body.ruleSet.version).toBe(2);
    const versions = (await agents.officerA.get("/api/rules/versions")).body.versions as Array<{ version: number; isActive: boolean }>;
    expect(versions.filter((v) => v.isActive).map((v) => v.version)).toEqual([2]);
  });

  it("6. not eligible under v2 -> appeal -> upheld; original decision preserved and replayable", async () => {
    const d2 = (await as("get", "/api/me/drives")).body.drives[0];
    expect(d2.decision.ruleVersion).toBe(2);
    expect(d2.decision.eligible).toBe(false);
    expect(d2.decision.reasons.find((r: { ruleId: string }) => r.ruleId === "r1").message).toMatch(/CGPA >= 8/);
    const originalId = d2.decision.id as string;

    const appeal = await as("post", "/api/appeals").send({ decisionId: originalId, reason: "My CGPA was updated recently" });
    expect(appeal.status).toBe(201);
    expect((await as("post", "/api/appeals").send({ decisionId: originalId, reason: "again please" })).status).toBe(409);

    const queue = (await agents.officerA.get("/api/appeals?status=open")).body.appeals as Array<{ _id: string; studentName: string }>;
    const mine = queue.find((a) => a.studentName === "Demo Student")!;
    const decided = await agents.officerA.post(`/api/appeals/${mine._id}/decide`).send({ uphold: true, note: "Documents verified" });
    expect(decided.status).toBe(200);

    const after = (await as("get", "/api/me/drives")).body.drives[0];
    expect(after.decision.eligible).toBe(true);
    expect(after.decision.overrideReason).toBe("appeal_upheld");
    expect(after.decision.id).not.toBe(originalId);

    // original preserved untouched
    const original = (await as("get", `/api/decisions/${originalId}`)).body.decision;
    expect(original.eligible).toBe(false);
    expect(original.overrideReason).toBeUndefined();

    // replay is identical for the original, the v1 decision and the override
    for (const id of [originalId, firstDecisionId, after.decision.id]) {
      const rp = (await as("get", `/api/decisions/${id}/replay`)).body;
      expect(rp.identical).toBe(true);
      expect(rp.inputHashValid).toBe(true);
    }
    expect(await runWithTenant(tenantA, async () => await Decision.countDocuments({ userId: student.id }))).toBeGreaterThanOrEqual(3);
  });

  it("7. audit chain verifies, tamper breaks it at the edited seq", async () => {
    expect((await agents.officerA.get("/api/audit/verify")).body).toEqual({ valid: true });
    const t = await agents.officerA.post("/api/audit/demo-tamper").send({});
    expect(t.status).toBe(200);
    const v = (await agents.officerA.get("/api/audit/verify")).body;
    expect(v.valid).toBe(false);
    expect(v.brokenAtSeq).toBe(t.body.tampered.seq);
  });

  it("8. dashboard, drive clash, JD extraction -> approval -> demand/supply", async () => {
    const heat = (await agents.officerA.get("/api/dashboard/heatmap")).body;
    expect(heat.rows.length).toBeGreaterThan(0);
    expect(heat.states).toEqual(["claimed", "observed", "evidence_linked", "verified", "expired"]);
    const metrics = (await agents.officerA.get("/api/dashboard/metrics")).body;
    expect(metrics.eligiblePerDrive).toHaveLength(2);
    expect(metrics.totalVerifiedSkills).toBeGreaterThan(0);

    const drives = (await agents.officerA.get("/api/drives")).body.drives as Array<{ date: string; company: string }>;
    const clash = await agents.officerA.post("/api/drives").send({ company: "Clash Inc", roleTitle: "SDE", date: drives[0].date });
    expect(clash.status).toBe(409);
    expect(clash.body.error.message).toContain(drives[0].company);

    const jd = await agents.officerA.post("/api/jd").send({
      title: "Platform Engineer",
      text: "We are hiring a platform engineer with strong Kubernetes, Docker and Redis skills plus Underwater Basket Weaving.",
    });
    expect(jd.status).toBe(201);
    expect(jd.body.skills.sort()).toEqual(["Docker", "Kubernetes", "Redis"]); // unknown label dropped
    const pending = (await agents.officerA.get("/api/approvals?status=pending")).body.items as Array<{ _id: string; kind: string }>;
    const item = pending.find((i) => i.kind === "jd_skills")!;
    expect((await agents.officerA.post(`/api/approvals/${item._id}/decide`).send({ approve: true })).status).toBe(200);
    const ds = (await agents.officerA.get("/api/dashboard/demand-supply")).body.rows as Array<{ label: string; demand: number }>;
    expect(ds.find((r) => r.label === "Kubernetes")!.demand).toBe(1);
  });

  it("9. tenant B cannot see any tenant A data", async () => {
    const b = agents.officerB;
    const audit = await b.get("/api/audit?limit=200");
    expect(JSON.stringify(audit.body)).not.toContain(student.id);
    expect((await b.get("/api/approvals")).body.items.every((i: { payload: { studentName?: string } }) => i.payload.studentName !== "Demo Student")).toBe(true);
    expect((await b.get("/api/appeals")).body.appeals).toEqual([]);
    expect((await b.get(`/api/decisions/${firstDecisionId}`)).status).toBe(404);
    expect((await b.get(`/api/decisions/${firstDecisionId}/replay`)).status).toBe(404);
    expect((await b.get("/api/recruiter/search?skill=TypeScript")).body.results.every((r: { student: { name: string } }) => r.student.name !== "Demo Student")).toBe(true);
    expect((await b.get("/api/jd")).body.jds.some((j: { title: string }) => j.title === "Platform Engineer")).toBe(false);
    expect((await b.get("/api/audit/verify")).body.valid).toBe(true);
  });

  it("RBAC: students cannot use officer endpoints; mentors cannot approve their own attestation", async () => {
    expect((await as("get", "/api/approvals")).status).toBe(403);
    expect((await as("post", "/api/rules/publish").send({})).status).toBe(403);

    const ts = await agents.mentorA.get("/api/attestations/students");
    const target = ts.body.students.find((s: { name: string }) => s.name === "Demo Student");
    const skills = (await agents.mentorA.get("/api/skills/catalog")).body.skills as Array<{ _id: string; label: string }>;
    const att = await agents.mentorA.post("/api/attestations").send({ userId: target._id, skillId: skills.find((s) => s.label === "Rust")!._id, note: "Built a CLI in Rust with me" });
    expect(att.status).toBe(201);
    const self = await agents.mentorA.post(`/api/approvals/${att.body.approval._id}/decide`).send({ approve: true });
    expect(self.status).toBe(403);
    const byOfficer = await agents.officerA.post(`/api/approvals/${att.body.approval._id}/decide`).send({ approve: true });
    expect(byOfficer.status).toBe(200);
  });
});
