import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../app";
import { runWithTenant } from "../db/context";
import { Application, Drive, EmailJob, Tenant, User } from "../db/models";
import { setMailTransport } from "../modules/email/mailer";
import { runOnce } from "../modules/email/worker";
import { seedDatabase } from "../seed/seed";
import { fakeTransport } from "./fakeMail";
import { loginAgent, newStudent } from "./helpers";
import { startTestDb, stopTestDb } from "./testDb";

const app = createApp();
const DAY = 24 * 3600 * 1000;
let tenantA: string;
let tenantB: string;

beforeAll(async () => {
  await startTestDb();
  await seedDatabase({ reset: true });
  tenantA = String((await Tenant.findOne({ name: "Demo College A" }))!._id);
  tenantB = String((await Tenant.findOne({ name: "Demo College B" }))!._id);
});
afterAll(stopTestDb);
afterEach(() => setMailTransport(null));

const inA = <T>(fn: () => Promise<T>) => runWithTenant(tenantA, fn);

/** A published drive in college A with a window starting two days from now, and one shortlisted student. */
async function shortlisted(name: string, driveOver: Record<string, unknown> = {}) {
  const s = await newStudent(app, tenantA, name);
  const email = `${name.toLowerCase().replace(/\s+/g, ".")}@college.edu`;
  return inA(async () => {
    await User.updateOne({ _id: s.id }, { $set: { collegeEmail: email } });
    const start = new Date(Date.now() + 2 * DAY);
    start.setUTCHours(9, 0, 0, 0);
    const drive = await Drive.create({
      company: `Calco ${name}`, roleTitle: "Backend Engineer", jdText: "x".repeat(30), deadline: new Date(Date.now() + DAY), status: "published", publishedAt: new Date(),
      requiredSkills: ["SQL"], interviewMinutes: 30, interviewer: `Ms. ${name}`, meetingUrl: "https://meet.example.com/room-1",
      availability: [{ start, end: new Date(start.getTime() + 4 * 3600 * 1000) }], ...driveOver,
    });
    const application = await Application.create({ userId: s.id, driveId: drive._id, stage: "shortlisted", stageHistory: [{ stage: "shortlisted", at: new Date() }] });
    return { s, email, drive, application, start };
  });
}

describe("interview meeting link, calendar file and invite email", () => {
  it("saves the drive's link on the slot, rejects unsafe links, and shows it to the student", async () => {
    const { s, drive, application, start } = await shortlisted("Link Student");
    const officer = await loginAgent(app, "officer.a@demo.test");
    const slot = { applicationId: String(application._id), start: start.toISOString(), end: new Date(start.getTime() + 30 * 60000).toISOString() };

    for (const bad of ["javascript:alert(1)", "http://meet.example.com/x", "data:text/html,hi"]) {
      const res = await officer.post(`/api/drives/${drive._id}/slots`).send({ slots: [{ ...slot, meetingUrl: bad }] });
      expect(res.status).toBe(400);
    }
    const ok = await officer.post(`/api/drives/${drive._id}/slots`).send({ slots: [slot] });
    expect(ok.status).toBe(201);
    expect(ok.body).toMatchObject({ scheduled: 1, emailed: 0, emailConfigured: false }); // no SMTP: saved, nobody emailed

    const mine = (await s.get("/api/me/interviews")).body.interviews;
    expect(mine).toHaveLength(1);
    expect(mine[0].meetingUrl).toBe("https://meet.example.com/room-1");
    expect((await s.get("/api/me/drives")).body.drives.find((d: { id: string }) => d.id === String(drive._id)).interviews[0].meetingUrl).toBe("https://meet.example.com/room-1");

    // a per-slot link wins over the drive's
    const moved = { ...slot, start: new Date(start.getTime() + 60 * 60000).toISOString(), end: new Date(start.getTime() + 90 * 60000).toISOString(), meetingUrl: "https://zoom.example.com/j/42" };
    expect((await officer.post(`/api/drives/${drive._id}/slots`).send({ slots: [moved] })).status).toBe(201);
    const after = (await s.get("/api/me/interviews")).body.interviews;
    expect(after).toHaveLength(1); // the old slot was cancelled
    expect(after[0].meetingUrl).toBe("https://zoom.example.com/j/42");
  });

  it("serves a calendar file only to the student it belongs to", async () => {
    const { s, drive, application, start } = await shortlisted("Ics Student");
    const officer = await loginAgent(app, "officer.a@demo.test");
    await officer.post(`/api/drives/${drive._id}/slots`).send({ slots: [{ applicationId: String(application._id), start: start.toISOString(), end: new Date(start.getTime() + 30 * 60000).toISOString() }] });
    const id = (await s.get("/api/me/interviews")).body.interviews[0].id;

    const one = await s.get(`/api/me/interviews/${id}/ics`);
    expect(one.status).toBe(200);
    expect(one.headers["content-type"]).toContain("text/calendar");
    expect(one.text).toContain(`UID:application-${application._id}@praman`);
    expect(one.text).toContain("URL:https://meet.example.com/room-1");
    expect(one.text.match(/BEGIN:VALARM/g)).toHaveLength(2);
    expect((await s.get("/api/me/interviews.ics")).text).toContain("BEGIN:VEVENT");

    const other = await newStudent(app, tenantA, "Other Student");
    expect((await other.get(`/api/me/interviews/${id}/ics`)).status).toBe(404);
    expect((await officer.get(`/api/me/interviews/${id}/ics`)).status).toBe(403);
    expect((await request(app).get(`/api/me/interviews/${id}/ics`)).status).toBe(401);
  });

  it("queues an invite email with an .ics, and a reschedule updates the same calendar event", async () => {
    const mail = fakeTransport();
    setMailTransport(mail.transport);
    const { s, email, drive, application, start } = await shortlisted("Mail Student");
    const officer = await loginAgent(app, "officer.a@demo.test");
    const at = (mins: number) => ({ start: new Date(start.getTime() + mins * 60000).toISOString(), end: new Date(start.getTime() + (mins + 30) * 60000).toISOString() });

    const first = await officer.post(`/api/drives/${drive._id}/slots`).send({ slots: [{ applicationId: String(application._id), ...at(0) }] });
    expect(first.body).toMatchObject({ scheduled: 1, emailed: 1, emailConfigured: true });
    expect((await officer.post(`/api/drives/${drive._id}/slots`).send({ slots: [{ applicationId: String(application._id), ...at(60) }] })).body.emailed).toBe(1);

    // the first slot was replaced before its email went out, so only the current time is sent
    await runOnce();
    const jobs = await inA(async () => await EmailJob.find({ driveId: drive._id }).lean());
    expect(jobs).toHaveLength(2);
    expect(mail.sent).toHaveLength(1);
    const sent = mail.sent[0];
    expect(sent.to).toBe(email);
    expect(sent.subject).toContain("Interview");
    expect(sent.text).toContain("https://meet.example.com/room-1");
    expect(sent.text).toContain("Asia/Kolkata");
    expect(sent.icalEvent?.method).toBe("REQUEST");
    expect(sent.icalEvent?.content).toContain(`UID:application-${application._id}@praman`);
    expect(sent.icalEvent?.content).toContain("SEQUENCE:1"); // second slot for this application
    expect(sent.icalEvent?.content).toContain("METHOD:REQUEST");
    void s;
  });
});

describe("recording offers and the placement report", () => {
  it("records an offer only after an interview is scheduled", async () => {
    const { application, drive, start } = await shortlisted("Offer Student");
    const officer = await loginAgent(app, "officer.a@demo.test");
    expect((await officer.post(`/api/applications/${application._id}/offer`).send({ ctcLpa: 12 })).status).toBe(409); // still only shortlisted
    await officer.post(`/api/drives/${drive._id}/slots`).send({ slots: [{ applicationId: String(application._id), start: start.toISOString(), end: new Date(start.getTime() + 30 * 60000).toISOString() }] });

    expect((await officer.post(`/api/applications/${application._id}/offer`).send({ ctcLpa: -1 })).status).toBe(400);
    expect((await officer.post(`/api/applications/${application._id}/offer`).send({ ctcLpa: 12, status: "paid" })).status).toBe(400);
    expect((await officer.post(`/api/applications/${application._id}/offer`).send({ ctcLpa: 12 })).status).toBe(200);
    const row = await inA(async () => await Application.findById(application._id).lean());
    expect(row).toMatchObject({ stage: "offered", offer: { ctc: 12, status: "offered" } });
    expect(row!.stageHistory.at(-1)).toMatchObject({ stage: "offered" });

    // pending offer is not "placed"; accepting it is
    const pending = (await officer.get("/api/officer/reports?tab=placed")).body.rows.map((r: { name: string }) => r.name);
    expect(pending).not.toContain("Offer Student");
    expect((await officer.get("/api/officer/reports?tab=offers")).body.rows.map((r: { name: string }) => r.name)).toContain("Offer Student");
    expect((await officer.post(`/api/applications/${application._id}/offer`).send({ ctcLpa: 14.5, status: "accepted" })).status).toBe(200);
  });

  it("reports who is placed and at what package, and agrees with analytics", async () => {
    const officer = await loginAgent(app, "officer.a@demo.test");
    const placed = (await officer.get("/api/officer/reports?tab=placed")).body;
    const row = placed.rows.find((r: { name: string }) => r.name === "Offer Student");
    expect(row).toMatchObject({ status: "placed", statusLabel: "Placed", company: "Calco Offer Student", roleTitle: "Backend Engineer", ctcLpa: 14.5 });
    expect(placed.summary.placed).toBeGreaterThanOrEqual(1);
    expect(placed.summary.highestLpa).toBeGreaterThanOrEqual(14.5);
    expect(placed.summary.byCompany.find((c: { company: string }) => c.company === "Calco Offer Student")).toMatchObject({ placed: 1, averageLpa: 14.5 });

    const all = (await officer.get("/api/officer/reports?tab=all")).body;
    expect(all.rows.length).toBe(all.summary.students);
    expect(all.rows[0].status).toBe("placed"); // placed first
    expect((await officer.get("/api/officer/reports?tab=not_placed")).body.rows.every((r: { status: string }) => r.status !== "placed" && r.status !== "offered")).toBe(true);
    expect((await officer.get("/api/officer/reports?q=offer%20stu")).body.rows.map((r: { name: string }) => r.name)).toEqual(["Offer Student"]);

    const analytics = (await officer.get("/api/officer/analytics")).body;
    expect(analytics.students.placed).toBe(placed.summary.placed);
    expect((await officer.get("/api/officer/reports?tab=oops")).status).toBe(400);
  });

  it("exports CSV that cannot run as a formula, and keeps colleges apart", async () => {
    await inA(async () => await User.create({ role: "student", name: "=HYPERLINK(1)", email: "hostile@test.edu", onboardingDone: true }));
    const officer = await loginAgent(app, "officer.a@demo.test");
    const csv = await officer.get("/api/officer/reports.csv?tab=all");
    expect(csv.status).toBe(200);
    expect(csv.headers["content-type"]).toContain("text/csv");
    expect(csv.text.split("\r\n")[0]).toContain('"Package (LPA)"');
    expect(csv.text).toContain(`"'=HYPERLINK(1)"`);
    expect(csv.text).not.toMatch(/^"=/m);

    const officerB = await loginAgent(app, "officer.b@demo.test");
    const b = (await officerB.get("/api/officer/reports?tab=all")).body;
    expect(b.rows.map((r: { name: string }) => r.name)).not.toContain("Offer Student");
    expect(b.summary.placed).toBe(0);
    const s = await newStudent(app, tenantB, "Plain Student");
    expect((await s.get("/api/officer/reports")).status).toBe(403);
    void tenantB;
  });
});
