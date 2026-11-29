import { afterEach, describe, expect, it } from "vitest";
import { runWithTenant } from "../db/context";
import { Application, Drive, EmailBatch, EmailJob, SkillTest, Tenant, User } from "../db/models";
import { setMailTransport } from "../modules/email/mailer";
import { fakeTransport } from "./fakeMail";
import { loginAgent } from "./helpers";
import { useMockHarness, type Student } from "./aimockHarness";

const h = useMockHarness();
afterEach(() => setMailTransport(null));
const DAY = 864e5;

async function learner(name: string, over: { cgpa?: number } = {}) {
  const s = await h.student(name);
  await s.put("/api/me/profile/basics").send({ name, collegeEmail: `${name.toLowerCase().replace(/[^a-z]/g, "")}@college.edu`, branch: "CSE", gradYear: 2026, targetRole: "Full-Stack Developer" });
  await s.put("/api/me/profile/skills").send({ skills: ["React", "Node.js"].map((n) => ({ name: n })) });
  const officer = await loginAgent(h.app, "officer.a@demo.test");
  await officer.patch(`/api/officer/students/${s.id}/academics`).send({ cgpa: over.cgpa ?? 8, backlogs: 0 });
  return s;
}
const verify = (s: Student, ...skills: string[]) => Promise.all(skills.map((skill) => h.inTenant(() => SkillTest.create({ userId: s.id, skill, status: "passed", correct: 9, total: 10, percent: 90, completedAt: new Date(), expiresAt: new Date() }))));
const makeDrive = () => h.inTenant(() => Drive.create({ company: "Acme", roleTitle: "SDE", status: "published", deadline: new Date(Date.now() + 7 * DAY), requiredSkills: ["React", "Node.js"], preferredSkills: [], minCgpa: 7 }));
/** A student who is ready for the drive (React verified; Node.js verified too unless `strong` is false) and has applied. */
async function applied(driveId: unknown, name: string, strong = true) {
  const s = await learner(name);
  await verify(s, "React", ...(strong ? ["Node.js"] : []));
  const r = await s.post("/api/me/applications").send({ driveId: String(driveId) });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return s;
}
const officer = () => loginAgent(h.app, "officer.a@demo.test");
const appIdOf = async (s: Student, driveId: unknown) => String((await h.inTenant(() => Application.findOne({ userId: s.id, driveId }).lean()))!._id);
const jobs = (driveId: unknown) => h.inTenant(() => EmailJob.find({ driveId }).lean());

describe("applicants and proof drawer", () => {
  it("come back bucketed and sorted, with counts", async () => {
    const d = await makeDrive();
    const strong = await applied(d._id, "Strong Sia");
    const mid = await applied(d._id, "Middle Max", false); // React verified, Node.js claimed: 62.5
    const weak = await learner("Weak Wes"); // never applied through the API: a below-threshold applicant created directly
    await h.inTenant(() => Application.create({ userId: weak.id, driveId: d._id, stage: "applied", stageHistory: [] }));
    const r = (await (await officer()).get(`/api/drives/${d._id}/applications`)).body;
    expect(r.buckets).toEqual({ auto_shortlisted: 1, borderline: 1, below_threshold: 1 });
    expect(r.applications.map((a: { student: { name: string } }) => a.student.name)).toEqual(["Strong Sia", "Middle Max", "Weak Wes"]);
    expect(r.applications[0]).toMatchObject({ match: { score: 100, bucket: "auto_shortlisted" }, matchAtApply: { bucket: "auto_shortlisted" }, student: { cgpa: 8, verifiedCount: 2 } });
    void strong; void mid;
  });

  it("the proof drawer lists verified skills with evidence, hides the mock interview until the student opts in, and has no public link", async () => {
    const d = await makeDrive();
    const s = await applied(d._id, "Proof Pia");
    const o = await officer();
    const id = await appIdOf(s, d._id);
    const first = (await o.get(`/api/drives/${d._id}/applications/${id}/proof`)).body;
    expect(first.verified.map((v: { name: string }) => v.name).sort()).toEqual(["Node.js", "React"]);
    expect(first.verified[0].evidences[0]).toMatchObject({ source: "skill_test", tier: "verified" });
    expect(first.mock).toEqual({ shared: false });
    expect(first.academics.confirmed).toMatchObject({ cgpa: 8 });
    expect(JSON.stringify(first)).not.toMatch(/token|\/p\//);
    expect((await s.put("/api/me/mock-share").send({ share: true })).body.share).toBe(true);
    expect((await o.get(`/api/drives/${d._id}/applications/${id}/proof`)).body.mock).toMatchObject({ shared: true });
  });
});

describe("approval gate", () => {
  it("preview changes nothing", async () => {
    setMailTransport(fakeTransport().transport);
    const d = await makeDrive();
    const s = await applied(d._id, "Preview Pat");
    const o = await officer();
    const r = await o.post(`/api/drives/${d._id}/shortlist/preview`).send({});
    expect(r.status).toBe(200);
    expect(r.body.counts).toEqual({ selected: 1, willEmail: 1, skipped: 0 });
    expect(r.body.recipients[0]).toMatchObject({ name: "Preview Pat", email: "previewpat@college.edu", matchScore: 100, verifiedCount: 2, cgpa: 8, issues: [] });
    expect(r.body.email.subject).toBe("You are shortlisted: SDE at Acme");
    expect(r.body.emailConfigured).toBe(true);
    expect((await h.inTenant(() => Application.findOne({ userId: s.id }).lean()))!.stage).toBe("applied");
    expect(await jobs(d._id)).toHaveLength(0);
    expect(await h.inTenant(() => EmailBatch.countDocuments({ driveId: d._id }))).toBe(0);
  });

  it("flags students with no email, erased students, closed applications and unconfirmed academics", async () => {
    setMailTransport(fakeTransport().transport);
    const d = await makeDrive();
    const noMail = await applied(d._id, "No Mail Nia");
    const erased = await applied(d._id, "Erased Eve");
    const closed = await applied(d._id, "Closed Cal");
    await h.inTenant(async () => {
      const { Types } = await import("mongoose");
      await User.updateOne({ _id: new Types.ObjectId(noMail.id) }, { $set: { collegeEmail: "", email: `none-${noMail.id}@erased.invalid` } });
      await User.updateOne({ _id: new Types.ObjectId(erased.id) }, { $set: { erasedAt: new Date() } });
      await Application.updateOne({ userId: new Types.ObjectId(closed.id) }, { $set: { stage: "rejected" } });
    });
    const ids = await Promise.all([noMail, erased, closed].map((s) => appIdOf(s, d._id)));
    const r = (await (await officer()).post(`/api/drives/${d._id}/shortlist/preview`).send({ applicationIds: ids })).body;
    const by = Object.fromEntries(r.recipients.map((x: { name: string; issues: string[] }) => [x.name, x.issues]));
    expect(by["No Mail Nia"]).toContain("no_email");
    expect(by["Erased Eve"]).toContain("erased");
    expect(by["Closed Cal"]).toContain("not_open");
    expect(r.counts.willEmail).toBe(0);
  });

  it("confirm shortlists the selected students and stores one job each before it returns 202", async () => {
    setMailTransport(fakeTransport().transport);
    const d = await makeDrive();
    const a = await applied(d._id, "Confirm Ann");
    const b = await applied(d._id, "Confirm Bob");
    const c = await applied(d._id, "Unchecked Cy");
    const ids = await Promise.all([a, b].map((s) => appIdOf(s, d._id)));
    const r = await (await officer()).post(`/api/drives/${d._id}/shortlist/confirm`).send({ applicationIds: ids, subject: "Hello\nBcc: x@y.z", note: "Bring ID" });
    expect(r.status).toBe(202);
    expect(r.body).toMatchObject({ shortlisted: 2, queued: 2, alreadyQueued: 0, skipped: [] });
    expect((await jobs(d._id)).map((j) => j.status)).toEqual(["queued", "queued"]);
    const batch = (await h.inTenant(() => EmailBatch.findById(r.body.batchId).lean()))!;
    expect(batch.subject).toBe("Hello Bcc: x@y.z");
    expect(batch.note).toBe("Bring ID");
    const stage = async (s: Student) => (await h.inTenant(() => Application.findOne({ userId: s.id }).lean()))!.stage;
    expect([await stage(a), await stage(b), await stage(c)]).toEqual(["shortlisted", "shortlisted", "applied"]);
  });

  it("confirming twice, or twice at once, shortlists each student once and queues one email each", async () => {
    setMailTransport(fakeTransport().transport);
    const d = await makeDrive();
    const students = await Promise.all(["Twice Ann", "Twice Ben", "Twice Cat"].map((n) => applied(d._id, n)));
    const ids = await Promise.all(students.map((s) => appIdOf(s, d._id)));
    const o = await officer();
    const [x, y] = await Promise.all([o.post(`/api/drives/${d._id}/shortlist/confirm`).send({ applicationIds: ids }), o.post(`/api/drives/${d._id}/shortlist/confirm`).send({ applicationIds: ids })]);
    expect(x.body.shortlisted + y.body.shortlisted).toBe(3);
    expect(x.body.queued + y.body.queued).toBe(3);
    const again = await o.post(`/api/drives/${d._id}/shortlist/confirm`).send({ applicationIds: ids });
    expect(again.body).toMatchObject({ shortlisted: 0, queued: 0, alreadyQueued: 3, batchId: null });
    expect(await jobs(d._id)).toHaveLength(3);
  });

  it("answers 503 email_not_configured before changing anything when mail is not set up", async () => {
    setMailTransport(null);
    const d = await makeDrive();
    const s = await applied(d._id, "Nomail Nel");
    const r = await (await officer()).post(`/api/drives/${d._id}/shortlist/confirm`).send({ applicationIds: [await appIdOf(s, d._id)] });
    expect(r.status).toBe(503);
    expect(r.body.error.code).toBe("email_not_configured");
    expect((await h.inTenant(() => Application.findOne({ userId: s.id }).lean()))!.stage).toBe("applied");
    expect(await jobs(d._id)).toHaveLength(0);
  });

  it("notify:false shortlists without queuing anything", async () => {
    setMailTransport(null);
    const d = await makeDrive();
    const s = await applied(d._id, "Quiet Quin");
    const r = await (await officer()).post(`/api/drives/${d._id}/shortlist/confirm`).send({ applicationIds: [await appIdOf(s, d._id)], notify: false });
    expect(r.status).toBe(202);
    expect(r.body).toMatchObject({ shortlisted: 1, queued: 0, batchId: null });
    expect(await jobs(d._id)).toHaveLength(0);
  });

  it("skips an application that was rejected between preview and confirm", async () => {
    setMailTransport(fakeTransport().transport);
    const d = await makeDrive();
    const keep = await applied(d._id, "Keep Kim");
    const drop = await applied(d._id, "Drop Dan");
    const ids = await Promise.all([keep, drop].map((s) => appIdOf(s, d._id)));
    const o = await officer();
    await o.post(`/api/applications/${ids[1]}/reject`).send({});
    const r = await o.post(`/api/drives/${d._id}/shortlist/confirm`).send({ applicationIds: ids });
    expect(r.body).toMatchObject({ shortlisted: 1, queued: 1, skipped: [{ applicationId: ids[1], reason: "not_open" }] });
  });

  it("a retry completes a half-finished confirm (shortlisted, but no email queued)", async () => {
    setMailTransport(fakeTransport().transport);
    const d = await makeDrive();
    const s = await applied(d._id, "Half Hal");
    const id = await appIdOf(s, d._id);
    await h.inTenant(() => Application.updateOne({ _id: id }, { $set: { stage: "shortlisted" } }));
    const r = await (await officer()).post(`/api/drives/${d._id}/shortlist/confirm`).send({ applicationIds: [id] });
    expect(r.body).toMatchObject({ shortlisted: 0, queued: 1 });
    expect(await jobs(d._id)).toHaveLength(1);
  });

  it("shortlists a student with no email but reports that no email could be queued", async () => {
    setMailTransport(fakeTransport().transport);
    const d = await makeDrive();
    const s = await applied(d._id, "Nomail Nic");
    const { Types } = await import("mongoose");
    await h.inTenant(() => User.updateOne({ _id: new Types.ObjectId(s.id) }, { $set: { collegeEmail: "", email: `none-${s.id}@erased.invalid` } }));
    const id = await appIdOf(s, d._id);
    const r = await (await officer()).post(`/api/drives/${d._id}/shortlist/confirm`).send({ applicationIds: [id] });
    expect(r.body).toMatchObject({ shortlisted: 1, queued: 0, skipped: [{ applicationId: id, reason: "no_email" }] });
  });

  it("exports a CSV of the selection and neutralises spreadsheet formulas", async () => {
    const d = await makeDrive();
    const s = await applied(d._id, "Formula Fay");
    const { Types } = await import("mongoose");
    await h.inTenant(() => User.updateOne({ _id: new Types.ObjectId(s.id) }, { $set: { name: "=SUM(A1) Ann" } }));
    const id = await appIdOf(s, d._id);
    const r = await (await officer()).post(`/api/drives/${d._id}/shortlist/export`).send({ applicationIds: [id] });
    expect(r.status).toBe(200);
    expect(r.headers["content-type"]).toContain("text/csv");
    const [head, row] = r.text.split("\r\n");
    expect(head).toContain('"Name"');
    expect(row).toContain("\"'=SUM(A1) Ann\"");
    expect(row).toContain('"100"');
  });

  it("keeps colleges and roles apart", async () => {
    const d = await makeDrive();
    const s = await applied(d._id, "Scoped Sam");
    const id = await appIdOf(s, d._id);
    const other = await loginAgent(h.app, "officer.b@demo.test");
    for (const [method, url, body] of [
      ["get", `/api/drives/${d._id}/applications`, undefined],
      ["get", `/api/drives/${d._id}/applications/${id}/proof`, undefined],
      ["post", `/api/drives/${d._id}/shortlist/preview`, {}],
      ["post", `/api/drives/${d._id}/shortlist/confirm`, { applicationIds: [id], notify: false }],
      ["post", `/api/drives/${d._id}/shortlist/export`, { applicationIds: [id] }],
    ] as const) {
      const r = await (other as never as Record<string, (u: string) => { send: (b?: unknown) => Promise<{ status: number }> }>)[method](url).send(body);
      expect(r.status, `${method} ${url}`).toBe(404);
    }
    expect((await s.post(`/api/drives/${d._id}/shortlist/preview`).send({})).status).toBe(403);
    expect((await s.post(`/api/drives/${d._id}/shortlist/confirm`).send({ applicationIds: [id] })).status).toBe(403);
    void runWithTenant; void Tenant;
  });
});
