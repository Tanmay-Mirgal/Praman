import { afterEach, describe, expect, it } from "vitest";
import { AuditLog, Decision, Drive, EmailJob, SkillTest } from "../db/models";
import { setMailTransport } from "../modules/email/mailer";
import { runOnce } from "../modules/email/worker";
import { fakeTransport } from "./fakeMail";
import { loginAgent } from "./helpers";
import { useMockHarness } from "./aimockHarness";

const h = useMockHarness();
afterEach(() => setMailTransport(null));
const DAY = 864e5;

const makeDrive = (over: Record<string, unknown> = {}) =>
  h.inTenant(() => Drive.create({ company: "Acme", roleTitle: "SDE", status: "published", deadline: new Date(Date.now() + 7 * DAY), requiredSkills: ["React"], preferredSkills: [], minCgpa: 7.5, ...over }));
/** A student who is skill-ready for Acme but whose confirmed CGPA is below the cut-off. */
async function lowCgpa(name: string, cgpa = 7) {
  const s = await h.student(name);
  await s.put("/api/me/profile/basics").send({ name, collegeEmail: `${name.toLowerCase().replace(/[^a-z]/g, "")}@college.edu`, branch: "CSE", gradYear: 2026, targetRole: "Full-Stack Developer" });
  await s.put("/api/me/profile/skills").send({ skills: [{ name: "React" }] });
  await h.inTenant(() => SkillTest.create({ userId: s.id, skill: "React", status: "passed", correct: 9, total: 10, percent: 90, completedAt: new Date(), expiresAt: new Date() }));
  const o = await loginAgent(h.app, "officer.a@demo.test");
  await o.patch(`/api/officer/students/${s.id}/academics`).send({ cgpa, backlogs: 0 });
  return s;
}
const officer = () => loginAgent(h.app, "officer.a@demo.test");
const REASON = "My semester 6 result was delayed by the university; the final CGPA is 7.6.";
const file = (s: Awaited<ReturnType<typeof lowCgpa>>, driveId: unknown, over: Record<string, unknown> = {}) => s.post(`/api/me/drives/${driveId}/appeals`).send({ ruleId: "min_cgpa", reason: REASON, ...over });

describe("student appeals", () => {
  it("an eligible student cannot appeal", async () => {
    const d = await makeDrive();
    const s = await lowCgpa("Fine Fay", 9);
    const r = await file(s, d._id);
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe("not_appealable");
  });

  it("a skill gap is not appealable", async () => {
    const d = await makeDrive({ requiredSkills: ["Haskell"] });
    const s = await lowCgpa("Gap Gus", 9);
    expect((await file(s, d._id, { ruleId: "required_skills" })).status).toBe(400);
  });

  it("an ineligible student files one appeal per drive, and apply stays blocked while it is pending", async () => {
    const d = await makeDrive();
    const s = await lowCgpa("Appeal Ann");
    const r = await file(s, d._id);
    expect(r.status).toBe(201);
    expect(r.body.appeal).toMatchObject({ status: "pending", ruleId: "min_cgpa" });
    expect((await file(s, d._id)).status).toBe(409);
    const apply = await s.post("/api/me/applications").send({ driveId: String(d._id) });
    expect(apply.status).toBe(403);
    expect(apply.body.error.code).toBe("not_eligible");
  });

  it("the reason is length-checked and stripped of HTML", async () => {
    const d = await makeDrive();
    const s = await lowCgpa("Short Shu");
    expect((await file(s, d._id, { reason: "too short" })).status).toBe(400);
    expect((await file(s, d._id, { reason: "x".repeat(1001) })).status).toBe(400);
    const r = await file(s, d._id, { reason: "<b>Please</b> reconsider: <script>alert(1)</script>my result was delayed" });
    expect(r.status).toBe(201);
    expect(r.body.appeal.reason).not.toMatch(/[<>]/);
    expect(r.body.appeal.reason).toContain("Please");
  });

  it("no appeal after the deadline", async () => {
    const d = await makeDrive({ deadline: new Date(Date.now() - DAY) });
    const s = await lowCgpa("Late Lee");
    expect((await file(s, d._id)).status).toBe(409);
  });

  it("an accepted appeal opens exactly that drive, recorded in Decision and the audit log", async () => {
    const d = await makeDrive();
    const other = await makeDrive({ company: "Other Co" });
    const s = await lowCgpa("Accept Ava");
    const id = (await file(s, d._id)).body.appeal.id;
    const o = await officer();
    const dec = await o.post(`/api/appeals/${id}/decide`).send({ decision: "accept", note: "Result sheet verified" });
    expect(dec.status).toBe(200);
    expect(dec.body.appeal.status).toBe("accepted");
    expect((await s.post("/api/me/applications").send({ driveId: String(other._id) })).status).toBe(403);
    const apply = await s.post("/api/me/applications").send({ driveId: String(d._id) });
    expect(apply.status, JSON.stringify(apply.body)).toBe(201);
    const decision = await h.inTenant(() => Decision.findOne({ userId: s.id, driveId: d._id }).lean());
    expect(decision!.overrideReason).toBe(`appeal:${id}`);
    const log = await h.inTenant(() => AuditLog.find({ action: "appeal.accepted", subject: undefined }).lean());
    expect(log.some((e) => (e.payload as { appealId?: string }).appealId === id)).toBe(true);
  });

  it("My Drives shows what can be appealed, the appeal's state, and Ready to apply once accepted", async () => {
    const d = await makeDrive({ company: "ShowCo" });
    const s = await lowCgpa("Show Sam");
    const row = async () => ((await s.get("/api/me/drives")).body.drives as Array<{ id: string }>).find((x) => x.id === String(d._id))!;
    expect(await row()).toMatchObject({ tab: "all", appeal: null, appealable: [{ ruleId: "min_cgpa" }] });
    const id = (await file(s, d._id)).body.appeal.id;
    expect(await row()).toMatchObject({ appeal: { status: "pending" }, appealable: [] });
    await (await officer()).post(`/api/appeals/${id}/decide`).send({ decision: "accept" });
    expect(await row()).toMatchObject({ tab: "ready", appeal: { status: "accepted" } });
  });

  it("an accepted appeal never waives the skill requirement", async () => {
    const d = await makeDrive({ requiredSkills: ["React", "Haskell", "Erlang", "OCaml"] });
    const s = await lowCgpa("Skill Sue");
    const id = (await file(s, d._id)).body.appeal.id;
    await (await officer()).post(`/api/appeals/${id}/decide`).send({ decision: "accept" });
    const apply = await s.post("/api/me/applications").send({ driveId: String(d._id) });
    expect(apply.status).toBe(403);
    expect(apply.body.error.code).toBe("not_ready");
  });

  it("a rejection needs a note, stays blocked and cannot be re-filed", async () => {
    const d = await makeDrive();
    const s = await lowCgpa("Reject Rae");
    const id = (await file(s, d._id)).body.appeal.id;
    const o = await officer();
    expect((await o.post(`/api/appeals/${id}/decide`).send({ decision: "reject" })).status).toBe(400);
    expect((await o.post(`/api/appeals/${id}/decide`).send({ decision: "reject", note: "Cut-off is firm" })).status).toBe(200);
    expect((await o.post(`/api/appeals/${id}/decide`).send({ decision: "accept" })).status).toBe(409);
    expect((await s.get("/api/me/appeals")).body.appeals[0]).toMatchObject({ status: "rejected", decisionNote: "Cut-off is firm", company: "Acme" });
    expect((await s.post("/api/me/applications").send({ driveId: String(d._id) })).status).toBe(403);
    expect((await file(s, d._id)).status).toBe(409);
  });

  it("a withdrawn appeal can be filed again; others' appeals cannot be withdrawn", async () => {
    const d = await makeDrive();
    const s = await lowCgpa("Withdraw Wil");
    const other = await lowCgpa("Other Oz");
    const id = (await file(s, d._id)).body.appeal.id;
    expect((await other.del(`/api/me/appeals/${id}`)).status).toBe(404);
    expect((await s.del(`/api/me/appeals/${id}`)).status).toBe(200);
    expect((await file(s, d._id)).status).toBe(201);
  });

  it("students cannot decide or read the officer list", async () => {
    const d = await makeDrive();
    const s = await lowCgpa("Sneak Sol");
    const id = (await file(s, d._id)).body.appeal.id;
    expect((await s.post(`/api/appeals/${id}/decide`).send({ decision: "accept" })).status).toBe(403);
    expect((await s.get(`/api/drives/${d._id}/appeals`)).status).toBe(403);
  });

  it("another college's officer cannot see or decide it", async () => {
    const d = await makeDrive();
    const s = await lowCgpa("Iso Ida");
    const id = (await file(s, d._id)).body.appeal.id;
    const oB = await loginAgent(h.app, "officer.b@demo.test");
    expect((await oB.get(`/api/drives/${d._id}/appeals`)).status).toBe(404);
    expect((await oB.post(`/api/appeals/${id}/decide`).send({ decision: "accept" })).status).toBe(404);
    const sB = await h.studentB("Iso Ian");
    expect((await sB.get("/api/me/appeals")).body.appeals).toEqual([]);
  });

  it("each decision queues one notice, sent once", async () => {
    const mail = fakeTransport();
    setMailTransport(mail.transport);
    const d = await makeDrive({ company: "MailCo" });
    const s = await lowCgpa("Mail Mia");
    const id = (await file(s, d._id)).body.appeal.id;
    const o = await officer();
    expect((await o.post(`/api/appeals/${id}/decide`).send({ decision: "accept", note: "Approved" })).status).toBe(200);
    expect((await o.post(`/api/appeals/${id}/decide`).send({ decision: "accept" })).status).toBe(409);
    expect(await h.inTenant(() => EmailJob.countDocuments({ driveId: d._id, templateType: "appeal_decision" }))).toBe(1);
    await runOnce(new Date(Date.now() + 60_000)); // also flushes notices queued by the tests above
    const mine = mail.sent.filter((m) => m.subject.includes("MailCo"));
    expect(mine).toHaveLength(1);
    expect(mine[0].text).toContain("accepted");
    await runOnce(new Date(Date.now() + 120_000));
    expect(mail.sent.filter((m) => m.subject.includes("MailCo"))).toHaveLength(1); // nothing is sent twice
  });
});
