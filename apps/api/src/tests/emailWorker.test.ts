import { afterEach, describe, expect, it, vi } from "vitest";
import { Types } from "mongoose";
import { config } from "../config";
import { Application, Drive, EmailBatch, EmailJob, User } from "../db/models";
import { emailConfigured, setMailTransport, transportOptions } from "../modules/email/mailer";
import { enqueueBatch, retryFailed } from "../modules/email/queue";
import { recoverStale, runOnce } from "../modules/email/worker";
import { fakeTransport } from "./fakeMail";
import { loginAgent } from "./helpers";
import { useMockHarness, type Student } from "./aimockHarness";

const h = useMockHarness();
afterEach(() => setMailTransport(null));
// Just after the jobs are created, so they are due; backoff is measured from here.
const T0 = new Date(Date.now() + 60_000);
const after = (ms: number) => new Date(T0.getTime() + ms);
const MIN = 60_000;

/** A drive plus `n` shortlisted students, each with a stored email job, built directly in the database. */
async function setup(n: number, tweak: (i: number) => Record<string, unknown> = () => ({})) {
  const officerUser = (await h.inTenant(() => User.findOne({ role: "officer", email: "officer.a@demo.test" }).lean()))!;
  const drive = await h.inTenant(() => Drive.create({ company: "Acme", roleTitle: "SDE", status: "published", deadline: new Date(Date.now() + 864e5), requiredSkills: [] }));
  const students: Array<{ s: Student; app: { _id: Types.ObjectId }; to: string }> = [];
  for (let i = 0; i < n; i++) {
    const s = await h.student(`Worker W${i}`);
    const app = await h.inTenant(() => Application.create({ userId: s.id, driveId: drive._id, stage: "shortlisted", stageHistory: [], ...tweak(i) }));
    students.push({ s, app, to: `w${i}-${s.id}@college.edu` });
  }
  const queued = await h.inTenant(() =>
    enqueueBatch({ driveId: drive._id, createdBy: String(officerUser._id), templateType: "shortlist_notification", subject: "You are in", note: "Bring ID", recipients: students.map((x) => ({ studentId: new Types.ObjectId(x.s.id), applicationId: x.app._id, to: x.to })) }),
  );
  return { drive, students, batchId: new Types.ObjectId(queued.batchId!), officerUser };
}
const jobOf = (driveId: unknown, studentId: string) => h.inTenant(() => EmailJob.findOne({ driveId, studentId }).lean());

describe("email worker", () => {
  it("sends a queued job once, with a deterministic Message-ID and the officer as Reply-To", async () => {
    const mail = fakeTransport();
    setMailTransport(mail.transport);
    const { drive, students, officerUser } = await setup(1);
    expect(await runOnce(T0)).toEqual({ claimed: 1, sent: 1, failed: 0, retried: 0 });
    expect(mail.sent).toHaveLength(1);
    expect(mail.sent[0]).toMatchObject({ to: students[0].to, subject: "You are in", replyTo: officerUser.email });
    expect(mail.sent[0].text).toContain("Worker W0");
    expect(mail.sent[0].text).toContain("Bring ID");
    const job = (await jobOf(drive._id, students[0].s.id))!;
    expect(job).toMatchObject({ status: "sent", attempts: 1 });
    expect(job.sentAt).toEqual(T0);
    expect(job.messageId).toBe(mail.sent[0].messageId);
    expect(job.messageId).toContain(`praman-${job._id}`);
    expect((await runOnce(T0)).claimed).toBe(0); // nothing is sent twice
  });

  it("two workers running at once send each job exactly once", async () => {
    const mail = fakeTransport({ delayMs: 5 });
    setMailTransport(mail.transport);
    await setup(8);
    const [a, b] = await Promise.all([runOnce(T0), runOnce(T0)]);
    expect(a.sent + b.sent).toBe(8);
    expect(mail.sent).toHaveLength(8);
    expect(new Set(mail.sent.map((m) => m.to)).size).toBe(8);
  });

  it("never has more than three sends in flight", async () => {
    const mail = fakeTransport({ delayMs: 25 });
    setMailTransport(mail.transport);
    await setup(10);
    await runOnce(T0);
    expect(mail.sent).toHaveLength(10);
    expect(mail.state.peak).toBeLessThanOrEqual(3);
    expect(mail.state.peak).toBeGreaterThan(1);
  });

  it("retries a transient failure with backoff and gives up after four attempts with the server's reason", async () => {
    const mail = fakeTransport();
    setMailTransport(mail.transport);
    const { drive, students } = await setup(1);
    const to = students[0].to;
    mail.failNext(to, ...Array.from({ length: 4 }, () => ({ responseCode: 421, response: "421 try later" })));
    const sid = students[0].s.id;
    expect(await runOnce(T0)).toMatchObject({ retried: 1 });
    expect(await jobOf(drive._id, sid)).toMatchObject({ status: "queued", attempts: 1, lastError: "421 try later" });
    expect((await jobOf(drive._id, sid))!.availableAt).toEqual(after(30_000));
    expect((await runOnce(T0)).claimed).toBe(0); // not due yet
    expect((await runOnce(after(31_000))).retried).toBe(1);
    expect((await jobOf(drive._id, sid))!.availableAt).toEqual(after(31_000 + 120_000));
    expect((await runOnce(after(4 * MIN))).retried).toBe(1);
    expect(await runOnce(after(20 * MIN))).toMatchObject({ failed: 1 });
    expect(await jobOf(drive._id, sid)).toMatchObject({ status: "failed", attempts: 4, lastError: "421 try later" });
    expect(mail.sent).toHaveLength(0);
  });

  it("a transient failure that clears is delivered on the retry", async () => {
    const mail = fakeTransport();
    setMailTransport(mail.transport);
    const { drive, students } = await setup(1);
    mail.failNext(students[0].to, { code: "ETIMEDOUT", message: "timeout" });
    await runOnce(T0);
    await runOnce(after(MIN));
    expect(await jobOf(drive._id, students[0].s.id)).toMatchObject({ status: "sent", attempts: 2 });
    expect(mail.sent).toHaveLength(1);
  });

  it("a 550 fails at once with the exact reason and is not retried", async () => {
    const mail = fakeTransport();
    setMailTransport(mail.transport);
    const { drive, students } = await setup(1);
    mail.failNext(students[0].to, { responseCode: 550, response: "550 5.1.1 mailbox unavailable" });
    expect(await runOnce(T0)).toMatchObject({ failed: 1 });
    expect(await jobOf(drive._id, students[0].s.id)).toMatchObject({ status: "failed", attempts: 1, lastError: "550 5.1.1 mailbox unavailable" });
    expect((await runOnce(after(60 * MIN))).claimed).toBe(0);
  });

  it("a wrong SMTP password fails fast and Retry Failed delivers once it is fixed", async () => {
    const mail = fakeTransport();
    setMailTransport(mail.transport);
    const { drive, students, batchId } = await setup(2);
    for (const x of students) mail.failNext(x.to, { code: "EAUTH", message: "Invalid login: 535" });
    expect(await runOnce(T0)).toMatchObject({ failed: 2 });
    expect(await jobOf(drive._id, students[0].s.id)).toMatchObject({ status: "failed", lastError: "SMTP authentication failed", attempts: 1 });
    expect(await h.inTenant(() => retryFailed(batchId))).toBe(2);
    expect(await runOnce(after(MIN))).toMatchObject({ sent: 2 });
    expect(mail.sent).toHaveLength(2);
  });

  it("takes back a job whose worker died, and leaves a fresh claim alone", async () => {
    const mail = fakeTransport();
    setMailTransport(mail.transport);
    const { drive, students } = await setup(2);
    await h.inTenant(async () => {
      await EmailJob.updateOne({ driveId: drive._id, studentId: students[0].s.id }, { $set: { status: "processing", lockedAt: after(-6 * MIN), lockedBy: "dead", attempts: 1 } });
      await EmailJob.updateOne({ driveId: drive._id, studentId: students[1].s.id }, { $set: { status: "processing", lockedAt: after(-1 * MIN), lockedBy: "alive", attempts: 1 } });
    });
    expect(await recoverStale(T0)).toBe(1);
    await runOnce(T0);
    expect(mail.sent.map((m) => m.to)).toEqual([students[0].to]);
    expect(await jobOf(drive._id, students[1].s.id)).toMatchObject({ status: "processing", lockedBy: "alive" });
  });

  it("fails without sending when the student was erased, is no longer shortlisted, or has no address", async () => {
    const mail = fakeTransport();
    setMailTransport(mail.transport);
    const { drive, students } = await setup(3);
    await h.inTenant(async () => {
      await User.updateOne({ _id: new Types.ObjectId(students[0].s.id) }, { $set: { erasedAt: new Date() } });
      await Application.updateOne({ _id: students[1].app._id }, { $set: { stage: "rejected" } });
      await EmailJob.updateOne({ driveId: drive._id, studentId: students[2].s.id }, { $set: { to: "" } });
    });
    expect(await runOnce(T0)).toMatchObject({ failed: 3, sent: 0 });
    expect(mail.state.calls).toBe(0);
    const reasons = await Promise.all(students.map(async (x) => (await jobOf(drive._id, x.s.id))!.lastError));
    expect(reasons).toEqual(["The student's record was erased", "The student is no longer shortlisted for this drive", "No email address on record"]);
  });

  it("claims nothing while mail is not configured, so every job stays queued", async () => {
    setMailTransport(null);
    expect(emailConfigured()).toBe(false);
    const { drive } = await setup(2);
    expect(await runOnce(T0)).toEqual({ claimed: 0, sent: 0, failed: 0, retried: 0 });
    expect(await h.inTenant(() => EmailJob.countDocuments({ driveId: drive._id, status: "queued" }))).toBe(2);
  });

  it("builds a pooled, rate-limited transport from the environment", () => {
    expect(transportOptions()).toMatchObject({ pool: true, maxConnections: 3, rateDelta: 1000, rateLimit: config.smtp.ratePerSec });
    expect(config.smtp.ratePerSec).toBe(5);
  });

  it("never writes the SMTP password or a recipient address to the logs", async () => {
    const logs: string[] = [];
    const spies = (["log", "warn", "error", "info"] as const).map((m) => vi.spyOn(console, m).mockImplementation((...a: unknown[]) => void logs.push(a.map(String).join(" "))));
    const saved = config.smtp.pass;
    config.smtp.pass = "s3cret-pass-value";
    try {
      const mail = fakeTransport();
      setMailTransport(mail.transport);
      const { students } = await setup(1);
      mail.failNext(students[0].to, { code: "EAUTH", message: "Invalid login: s3cret-pass-value rejected" });
      await runOnce(T0);
      const all = logs.join("\n");
      expect(all).not.toContain("s3cret-pass-value");
      expect(all).not.toContain(students[0].to);
    } finally {
      config.smtp.pass = saved;
      spies.forEach((s) => s.mockRestore());
    }
  });
});

describe("delivery routes", () => {
  it("shows live batch progress and the reason for each failure", async () => {
    const mail = fakeTransport();
    setMailTransport(mail.transport);
    const { drive, students } = await setup(3);
    mail.failNext(students[1].to, { responseCode: 550, response: "550 no such user" });
    await h.inTenant(() => EmailJob.updateOne({ driveId: drive._id, studentId: students[2].s.id }, { $set: { status: "processing", lockedAt: new Date(), lockedBy: "w" } }));
    await runOnce(new Date());
    const o = await loginAgent(h.app, "officer.a@demo.test");
    const b = (await o.get(`/api/drives/${drive._id}/email-batches`)).body.batches[0];
    expect(b.progress).toEqual({ total: 3, queued: 0, processing: 1, sent: 1, failed: 1, done: false });
    expect(b.failed).toEqual([{ jobId: expect.any(String), name: "Worker W1", to: students[1].to, reason: "550 no such user", attempts: 1 }]);
  });

  it("retry-failed requeues only that college's failed jobs, and another college gets 404", async () => {
    const mail = fakeTransport();
    setMailTransport(mail.transport);
    const { drive, students, batchId } = await setup(2);
    mail.failNext(students[0].to, { responseCode: 550, response: "550 no such user" });
    await runOnce(T0);
    const other = await loginAgent(h.app, "officer.b@demo.test");
    expect((await other.post(`/api/email-batches/${batchId}/retry-failed`).send({})).status).toBe(404);
    expect((await other.get(`/api/drives/${drive._id}/email-batches`)).status).toBe(404);
    const o = await loginAgent(h.app, "officer.a@demo.test");
    expect((await o.post(`/api/email-batches/${batchId}/retry-failed`).send({})).body).toEqual({ retried: 1 });
    expect(await jobOf(drive._id, students[0].s.id)).toMatchObject({ status: "queued", attempts: 0 });
    expect(await h.inTenant(() => EmailBatch.countDocuments({ _id: batchId }))).toBe(1);
  });

  it("reports whether mail is set up without ever returning credentials, and is for officers only", async () => {
    const o = await loginAgent(h.app, "officer.a@demo.test");
    expect((await o.get("/api/email/status")).body).toEqual({ configured: false, from: null });
    setMailTransport(fakeTransport().transport);
    const on = (await o.get("/api/email/status")).body;
    expect(on.configured).toBe(true);
    expect(JSON.stringify(on)).not.toMatch(/pass/i);
    const student = await h.student("Nosy Nell");
    expect((await student.get("/api/email/status")).status).toBe(403);
    expect((await student.post(`/api/email-batches/${new Types.ObjectId()}/retry-failed`).send({})).status).toBe(403);
  });
});

describe("privacy", () => {
  it("erasure drops unsent mail and blanks addresses on sent mail; export lists emails without bodies", async () => {
    const mail = fakeTransport();
    setMailTransport(mail.transport);
    const { drive, students } = await setup(2);
    mail.failNext(students[1].to, { responseCode: 550, response: "550 no such user" });
    await runOnce(T0); // student 0 sent, student 1 failed
    const keep = students[0].s;
    const exported = JSON.parse((await keep.get("/api/me/export")).text);
    expect(exported.emails).toHaveLength(1);
    expect(exported.emails[0]).toMatchObject({ status: "sent", templateType: "shortlist_notification" });
    expect(JSON.stringify(exported.emails)).not.toMatch(/college\.edu|Bring ID/);
    expect((await keep.post("/api/me/erase").send({ confirm: "ERASE" })).status).toBe(200);
    expect((await jobOf(drive._id, keep.id))!.to).toBe("");
    const failed = students[1].s;
    expect((await failed.post("/api/me/erase").send({ confirm: "ERASE" })).status).toBe(200);
    expect(await jobOf(drive._id, failed.id)).toBeNull();
  });
});
