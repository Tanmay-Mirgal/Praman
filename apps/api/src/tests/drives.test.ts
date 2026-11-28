import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app";
import { Tenant } from "../db/models";
import { seedDatabase } from "../seed/seed";
import { loginAgent, newStudent } from "./helpers";
import { startTestDb, stopTestDb } from "./testDb";

const app = createApp();
let tenantA: string;
let tenantB: string;
const DAY = 24 * 3600 * 1000;

beforeAll(async () => {
  await startTestDb();
  await seedDatabase({ reset: true });
  tenantA = String((await Tenant.findOne({ name: "Demo College A" }))!._id);
  tenantB = String((await Tenant.findOne({ name: "Demo College B" }))!._id);
});
afterAll(stopTestDb);

async function profiled(tenant: string, name: string, skills: string[], cgpa?: number) {
  const s = await newStudent(app, tenant, name);
  await s.put("/api/me/profile/basics").send({
    name,
    collegeEmail: `${name.replace(/\s+/g, ".").toLowerCase()}@college.edu`,
    branch: "CSE",
    gradYear: 2026,
    targetRole: "Backend Developer",
    ...(cgpa ? { cgpa, backlogs: 0 } : {}),
  });
  await s.put("/api/me/profile/skills").send({ skills: skills.map((n) => ({ name: n })) });
  return s;
}

describe("drive, eligibility, shortlist, interviews", () => {
  let officer: Awaited<ReturnType<typeof loginAgent>>;
  let driveId: string;
  let s1: Awaited<ReturnType<typeof profiled>>;
  let s2: Awaited<ReturnType<typeof profiled>>;
  let s3: Awaited<ReturnType<typeof profiled>>;
  let win: { start: string; end: string };

  it("officer analyses a JD, reviews and publishes it", async () => {
    officer = await loginAgent(app, "officer.a@demo.test");
    const jd = "Backend engineer. You must know Node.js, Express and SQL. Docker is a plus. Good to have: Tableau.";
    const ai = (await officer.post("/api/drives/analyze").send({ jdText: jd })).body;
    expect(ai.required).toEqual(expect.arrayContaining(["Node.js", "Express", "SQL"]));
    expect(ai.preferred).toContain("Docker");
    expect(ai.source).toBe("template"); // offline fixture, labelled as such

    const start = new Date(Date.now() + 3 * DAY);
    start.setUTCHours(9, 0, 0, 0);
    win = { start: start.toISOString(), end: new Date(start.getTime() + 3 * 3600 * 1000).toISOString() };
    const created = await officer.post("/api/drives").send({
      company: "Zenith Labs",
      roleTitle: "Backend Engineer",
      jdText: jd,
      deadline: new Date(Date.now() + 10 * DAY).toISOString(),
      interviewMinutes: 30,
      interviewer: "Ms. Kapoor",
      availability: [win],
      requiredSkills: ai.required,
      preferredSkills: ai.preferred,
      minCgpa: 7,
      maxBacklogs: 0,
      publish: false,
    });
    expect(created.status).toBe(201);
    driveId = created.body.drive.id;

    s1 = await profiled(tenantA, "Eli One", ["Node.js", "Express", "SQL"]);
    expect((await s1.get("/api/me/drives")).body.drives.some((d: { id: string }) => d.id === driveId)).toBe(false); // draft is invisible
    expect((await officer.post(`/api/drives/${driveId}/publish`).send({})).status).toBe(200);
  });

  it("explains eligibility in plain language and never turns preferred skills into filters", async () => {
    s2 = await profiled(tenantA, "Fay Two", ["Node.js", "Express"], 8.2); // missing required SQL
    s3 = await profiled(tenantA, "Gus Three", ["Node.js", "Express", "SQL", "Docker"], 7.4);

    const d1 = (await s1.get("/api/me/drives")).body.drives.find((d: { id: string }) => d.id === driveId);
    expect(d1.eligibility.verdict).toBe("needs_confirmation"); // no CGPA on record yet
    expect(d1.eligibility.reasons.find((r: { ruleId: string }) => r.ruleId === "min_cgpa").message).toContain("Needs confirmation");
    expect(d1.eligibility.preferred[0]).toMatchObject({ skill: "Docker", matched: false });

    const d2 = (await s2.get("/api/me/drives")).body.drives.find((d: { id: string }) => d.id === driveId);
    // student-entered CGPA is shown as unconfirmed; the missing required skill is the real blocker
    expect(d2.eligibility.verdict).toBe("not_eligible");
    expect(d2.eligibility.summary).toContain("SQL");
    const blocked = await s2.post("/api/me/applications").send({ driveId });
    expect(blocked.status).toBe(403);

    // officer confirms academics, then the explanation changes
    await officer.patch(`/api/officer/students/${s1.id}/academics`).send({ cgpa: 8.0, backlogs: 0 });
    await officer.patch(`/api/officer/students/${s3.id}/academics`).send({ cgpa: 7.4, backlogs: 0 });
    const again = (await s1.get("/api/me/drives")).body.drives.find((d: { id: string }) => d.id === driveId);
    expect(again.eligibility.verdict).toBe("eligible");
    expect(again.eligibility.preferred[0].matched).toBe(false); // missing Docker did not block

    expect((await s1.post("/api/me/applications").send({ driveId })).status).toBe(201);
    expect((await s1.post("/api/me/applications").send({ driveId })).status).toBe(409);
    expect((await s3.post("/api/me/applications").send({ driveId })).status).toBe(201);
  });

  it("proposes a shortlist from real applications with reasons; the officer approves it", async () => {
    const apps = (await officer.get(`/api/drives/${driveId}/applications`)).body.applications;
    expect(apps).toHaveLength(2);

    // claims alone never make a shortlist: nobody has a verified required skill yet
    const none = (await officer.post(`/api/drives/${driveId}/shortlist/propose`).send({})).body;
    expect(none.proposed).toHaveLength(0);
    expect(none.excluded).toHaveLength(2);
    expect(none.excluded[0].reason).toContain("Required skills not verified");

    // the officer reviews evidence and confirms the required skills (this is one of the two routes to Verified)
    for (const sid of [s1.id, s3.id]) {
      for (const skill of ["Node.js", "Express", "SQL"]) {
        expect((await officer.post(`/api/officer/students/${sid}/skills/confirm`).send({ skill })).status).toBe(200);
      }
    }
    expect((await officer.post(`/api/officer/students/${s3.id}/skills/confirm`).send({ skill: "Docker" })).status).toBe(200);

    const prop = (await officer.post(`/api/drives/${driveId}/shortlist/propose`).send({})).body;
    expect(prop.proposed.map((p: { name: string }) => p.name)).toEqual(["Gus Three", "Eli One"]); // Gus also matches preferred Docker
    expect(prop.proposed[0].reasons.join(" ")).toContain("preferred");
    expect(prop.sampleSize).toBe(2);

    // nothing is shortlisted until the officer approves
    expect((await s1.get("/api/me/drives")).body.drives.find((d: { id: string }) => d.id === driveId).application.stage).toBe("applied");
    const approve = await officer.post(`/api/drives/${driveId}/shortlist/approve`).send({ applicationIds: prop.proposed.map((p: { applicationId: string }) => p.applicationId) });
    expect(approve.body.approved).toBe(2);
    expect((await s1.get("/api/me/drives")).body.drives.find((d: { id: string }) => d.id === driveId).application.stage).toBe("shortlisted");
  });

  it("suggests conflict-free slots, rechecks conflicts on save, and publishes to the student", async () => {
    const sug = (await officer.post(`/api/drives/${driveId}/slots/suggest`).send({})).body;
    expect(sug.suggestions).toHaveLength(2);
    const [a, b] = sug.suggestions;
    expect(new Date(a.end).getTime() - new Date(a.start).getTime()).toBe(30 * 60000);
    expect(new Date(b.start).getTime()).toBeGreaterThanOrEqual(new Date(a.end).getTime());

    // overlapping slots for the same interviewer in one batch are refused
    const clash = await officer.post(`/api/drives/${driveId}/slots`).send({
      slots: [
        { applicationId: a.applicationId, start: a.start, end: a.end },
        { applicationId: b.applicationId, start: a.start, end: a.end },
      ],
    });
    expect(clash.status).toBe(409);
    // outside the availability window is refused too
    const outside = await officer.post(`/api/drives/${driveId}/slots`).send({
      slots: [{ applicationId: a.applicationId, start: new Date(Date.now() + 20 * DAY).toISOString(), end: new Date(Date.now() + 20 * DAY + 1800000).toISOString() }],
    });
    expect(outside.status).toBe(409);

    const saved = await officer.post(`/api/drives/${driveId}/slots`).send({
      slots: sug.suggestions.map((x: { applicationId: string; start: string; end: string }) => ({ applicationId: x.applicationId, start: x.start, end: x.end })),
    });
    expect(saved.status).toBe(201);

    const mine = (await s1.get("/api/me/interviews")).body.interviews;
    expect(mine).toHaveLength(1);
    expect(mine[0].company).toBe("Zenith Labs");
    const card = (await s1.get("/api/me/drives")).body.drives.find((d: { id: string }) => d.id === driveId);
    expect(card.interviews).toHaveLength(1);
    expect(card.application.stage).toBe("interview_scheduled");

    // a later booking that overlaps an existing one for the same interviewer is caught at save time
    const taken = sug.suggestions.find((x: { applicationId: string }) => x.applicationId === a.applicationId);
    const other = sug.suggestions.find((x: { applicationId: string }) => x.applicationId !== a.applicationId);
    const late = await officer.post(`/api/drives/${driveId}/slots`).send({ slots: [{ applicationId: other.applicationId, start: taken.start, end: taken.end }] });
    expect(late.status).toBe(409);
    expect(JSON.stringify(late.body)).toContain("already booked");
  });

  it("isolates colleges", async () => {
    const officerB = await loginAgent(app, "officer.b@demo.test");
    expect((await officerB.get(`/api/drives/${driveId}/applications`)).status).toBe(404);
    expect((await officerB.post(`/api/drives/${driveId}/publish`).send({})).status).toBe(404);
    const outsider = await profiled(tenantB, "Hal Outsider", ["Node.js"]);
    const seen = (await outsider.get("/api/me/drives")).body.drives as Array<{ id: string }>;
    expect(seen.some((d) => d.id === driveId)).toBe(false);
    expect((await outsider.post("/api/me/applications").send({ driveId })).status).toBe(404);
    expect(win.start).toBeTruthy();
  });

  it("builds the officer dashboard from real records with sources", async () => {
    const d = (await officer.get("/api/officer/dashboard")).body;
    expect(d.activeDrives.count).toBeGreaterThanOrEqual(4); // 3 seeded + Zenith
    expect(d.skillDemand.sampleSize).toBe(d.activeDrives.count);
    const sql = d.skillDemand.skills.find((s: { skill: string }) => s.skill === "SQL");
    expect(sql.drives).toBeGreaterThanOrEqual(2);
    expect(d.skillDemand.source).toContain("published drive");
    expect(d.interviewsToSchedule.scheduled).toBe(2);
    expect(d.cohortProgress.source).toContain("students at your college");
  });

  it("lets an officer edit a published drive, records which fields changed, and keeps colleges and roles apart", async () => {
    const card = (await officer.get(`/api/drives/${driveId}/applications`)).body.drive;
    const body = {
      company: card.company,
      roleTitle: card.roleTitle,
      jdText: card.jdText,
      deadline: new Date(Date.now() + 12 * DAY).toISOString(),
      interviewMinutes: card.interviewMinutes,
      interviewer: card.interviewer,
      availability: card.availability,
      requiredSkills: ["Node.js", "Express"], // SQL is no longer required
      preferredSkills: card.preferredSkills,
      minCgpa: card.minCgpa,
      maxBacklogs: card.maxBacklogs,
    };
    const ok = await officer.patch(`/api/drives/${driveId}`).send(body);
    expect(ok.status).toBe(200);
    expect(ok.body.changed.sort()).toEqual(["deadline", "requiredSkills"]);
    expect(ok.body.drive.requiredSkills).toEqual(["Node.js", "Express"]);
    expect(ok.body.drive.status).toBe("published"); // editing never unpublishes

    // a published drive cannot be given a deadline that has already passed
    expect((await officer.patch(`/api/drives/${driveId}`).send({ ...body, deadline: new Date(Date.now() - DAY).toISOString() })).status).toBe(400);
    // availability must make sense
    expect((await officer.patch(`/api/drives/${driveId}`).send({ ...body, availability: [{ start: win.end, end: win.start }] })).status).toBe(400);
    // students and other colleges cannot edit
    expect((await s1.patch(`/api/drives/${driveId}`).send(body)).status).toBe(403);
    const officerB = await loginAgent(app, "officer.b@demo.test");
    expect((await officerB.patch(`/api/drives/${driveId}`).send(body)).status).toBe(404);
  });
});
