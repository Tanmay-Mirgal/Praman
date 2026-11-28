import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../app";
import { Drive, Skill, StudentSkill, Tenant, User } from "../db/models";
import { runWithTenant } from "../db/context";
import { seedDatabase } from "../seed/seed";
import { studentCookie } from "./helpers";
import { startTestDb, stopTestDb } from "./testDb";

const app = createApp();
let tenantA: string;
let driveId: string;
let good: { id: string; tenantId: string; name: string };
let weak: { id: string; tenantId: string; name: string };
const agents: Record<string, ReturnType<typeof request.agent>> = {};

const binary = (res: request.Response, cb: (err: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on("data", (c: Buffer) => chunks.push(c));
  res.on("end", () => cb(null, Buffer.concat(chunks)));
};

beforeAll(async () => {
  await startTestDb();
  await seedDatabase({ studentsPerTenant: 12, reset: true });
  tenantA = String((await Tenant.findOne({ name: "Demo College A" }))!._id);
  await runWithTenant(tenantA, async () => {
    const java = await Skill.findOne({ label: "Java" });
    const mk = async (name: string, cgpa: number) => {
      const u = await User.create({ role: "student", name, cgpa, backlogs: 0, branch: "CSE", gender: "female", category: "general", batchYear: 2026 });
      return { id: String(u._id), tenantId: tenantA, name, _id: u._id };
    };
    const g = await mk("Pipeline Good", 8.5);
    await StudentSkill.create({ userId: g._id, skillId: java!._id, state: "verified", source: "attestation", verifiedAt: new Date(), expiresAt: new Date(Date.now() + 1e10) });
    good = g;
    weak = await mk("Pipeline Weak", 5.0);
    driveId = String((await Drive.findOne().sort({ date: 1 }))!._id);
  });
  for (const [k, email] of [["officerA", "officer.a@demo.test"], ["recruiterA", "recruiter.a@demo.test"], ["officerB", "officer.b@demo.test"]] as const) {
    const a = request.agent(app);
    expect((await a.post("/api/auth/login").send({ email, password: "demo1234" })).status).toBe(200);
    agents[k] = a;
  }
});
afterAll(stopTestDb);

const as = (u: typeof good) => ({
  post: (url: string) => request(app).post(url).set("Cookie", studentCookie(u)),
  get: (url: string) => request(app).get(url).set("Cookie", studentCookie(u)),
});

describe("hiring pipeline", () => {
  let applicationId: string;

  it("only eligible students can apply, and only once", async () => {
    expect((await as(weak).post("/api/me/applications").send({ driveId })).status).toBe(403);
    const ok = await as(good).post("/api/me/applications").send({ driveId });
    expect(ok.status).toBe(201);
    expect(ok.body.application.stage).toBe("applied");
    applicationId = ok.body.application.id;
    expect((await as(good).post("/api/me/applications").send({ driveId })).status).toBe(409);
  });

  it("stages move forward only, offers need a CTC, and only officers can advance", async () => {
    const o = agents.officerA;
    const adv = (stage: string, extra: object = {}) => o.post(`/api/applications/${applicationId}/advance`).send({ stage, ...extra });

    expect((await as(good).post(`/api/applications/${applicationId}/advance`).send({ stage: "shortlisted" })).status).toBe(403);
    expect((await adv("offered", { ctc: 10 })).status).toBe(409); // cannot skip shortlist/interview
    expect((await adv("shortlisted", { note: "Strong repo evidence" })).status).toBe(200);
    expect((await adv("interviewed")).status).toBe(200);
    expect((await adv("offered")).body.error.code).toBe("ctc_required");
    const offered = await adv("offered", { ctc: 12.5 });
    expect(offered.status).toBe(200);
    expect(offered.body.application.offer).toMatchObject({ ctc: 12.5, status: "offered" });
    expect((await adv("joined")).status).toBe(200);
    expect((await adv("shortlisted")).status).toBe(409); // terminal
  });

  it("recruiters see the pipeline (no CGPA) and can leave feedback; every step is audited", async () => {
    const r = agents.recruiterA;
    const board = await r.get(`/api/drives/${driveId}/pipeline`);
    expect(board.status).toBe(200);
    const row = board.body.applications.find((a: { student: { name: string } }) => a.student.name === "Pipeline Good");
    expect(row.stage).toBe("joined");
    expect(row.student.cgpa).toBeUndefined();
    expect((await r.post(`/api/applications/${applicationId}/feedback`).send({ text: "Great communication" })).status).toBe(201);

    const audit = await agents.officerA.get("/api/audit?prefix=application.&limit=50");
    const actions = audit.body.items.map((e: { action: string }) => e.action);
    expect(actions).toEqual(expect.arrayContaining(["application.created", "application.advanced", "application.feedback"]));
    expect((await agents.officerA.get("/api/audit/verify")).body.valid).toBe(true);
  });

  it("tenant B cannot see or change tenant A applications", async () => {
    expect((await agents.officerB.post(`/api/applications/${applicationId}/advance`).send({ stage: "rejected" })).status).toBe(404);
    expect((await agents.officerB.get(`/api/drives/${driveId}/pipeline`)).status).toBe(404);
  });
});

describe("unified metrics + fairness category", () => {
  it("dashboard exposes the PS metrics", async () => {
    const m = (await agents.officerA.get("/api/dashboard/metrics")).body.pipeline;
    expect(m.students).toBeGreaterThan(10);
    expect(m.placementRate).toBeGreaterThan(0);
    expect(m.shortlistToOfferRatio).not.toBeNull();
    expect(m.avgTimeToShortlistDays).not.toBeNull();
    expect(m.verifiedSkillCoverage).toBeGreaterThan(0);
  });

  it("simulator reports fairness by gender, category and branch", async () => {
    const sim = await agents.officerA.post("/api/rules/simulate").send({
      definition: { rules: [{ id: "r1", type: "min_cgpa", value: 7, label: "CGPA >= 7" }] },
    });
    expect(sim.status).toBe(200);
    const cats = sim.body.fairness.category.map((g: { group: string }) => g.group);
    expect(cats).toEqual(expect.arrayContaining(["general"]));
    expect(sim.body.fairness.branch.length).toBeGreaterThan(0);
  });
});

describe("accreditation export + agent action log", () => {
  it("returns real PDF and XLSX files and a JSON preview", async () => {
    const o = agents.officerA;
    const json = await o.get("/api/reports/accreditation");
    expect(json.body.branches.length).toBeGreaterThan(0);
    expect(json.body.branches.some((b: { placed: number }) => b.placed > 0)).toBe(true);

    const pdf = await o.get("/api/reports/accreditation?format=pdf").buffer(true).parse(binary);
    expect(pdf.headers["content-type"]).toBe("application/pdf");
    expect((pdf.body as Buffer).subarray(0, 4).toString()).toBe("%PDF");

    const xlsx = await o.get("/api/reports/accreditation?format=xlsx").buffer(true).parse(binary);
    expect(xlsx.headers["content-type"]).toContain("spreadsheetml");
    expect((xlsx.body as Buffer).subarray(0, 2).toString()).toBe("PK"); // zip container
    expect((await request(app).get("/api/reports/accreditation")).status).toBe(401);
    expect((await as(good).get("/api/reports/accreditation")).status).toBe(403);
  });

  it("exports a drive as an .ics calendar file", async () => {
    const ics = await agents.officerA.get(`/api/drives/${driveId}/calendar.ics`);
    expect(ics.status).toBe(200);
    expect(ics.headers["content-type"]).toContain("text/calendar");
    expect(ics.text).toContain("BEGIN:VEVENT");
    expect(ics.text).toMatch(/SUMMARY:.*placement drive/);
    expect(ics.text).toMatch(/DTSTART;VALUE=DATE:\d{8}/);
    expect((await agents.officerB.get(`/api/drives/${driveId}/calendar.ics`)).status).toBe(404);
  });

  it("every AI call is written to the audit chain as agent.action", async () => {
    const o = agents.officerA;
    const jd = await o.post("/api/jd").send({ title: "Agent log check", text: "We need strong Docker and Redis skills for this backend role." });
    expect(jd.status).toBe(201);
    await new Promise((r) => setTimeout(r, 400)); // audit append is queued behind the request
    const log = await o.get("/api/audit?prefix=agent.&limit=20");
    const entry = log.body.items.find((e: { payload: { task: string } }) => e.payload.task === "jd");
    expect(entry).toBeTruthy();
    expect(entry.actor).toBe("agent:jd");
    expect(entry.payload.promptHash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(entry.payload)).not.toContain("Docker"); // no JD text in the audit payload
    expect((await o.get("/api/audit/verify")).body.valid).toBe(true);
  });
});
