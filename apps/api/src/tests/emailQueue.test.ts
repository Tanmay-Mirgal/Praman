import { describe, expect, it } from "vitest";
import { Types } from "mongoose";
import { runWithTenant } from "../db/context";
import { EmailBatch, EmailJob, Tenant } from "../db/models";
import { enqueueBatch, retryFailed } from "../modules/email/queue";
import { cleanSubject, renderShortlistEmail } from "../modules/email/templates";
import { useMockHarness } from "./aimockHarness";

const h = useMockHarness();
const oid = () => new Types.ObjectId();
const recipients = (n: number) => Array.from({ length: n }, (_, i) => ({ studentId: oid(), applicationId: oid(), to: `s${i}@college.edu` }));
const base = (driveId: Types.ObjectId, rs: ReturnType<typeof recipients>) => ({ driveId, createdBy: "officer", templateType: "shortlist_notification", subject: "Hi", note: "", recipients: rs });

describe("email queue", () => {
  it("stores every job before it returns", async () => {
    const driveId = oid();
    const rs = recipients(5);
    const r = await h.inTenant(() => enqueueBatch(base(driveId, rs)));
    expect(r).toMatchObject({ queued: 5, alreadyQueued: 0 });
    const jobs = await h.inTenant(() => EmailJob.find({ driveId }).lean());
    expect(jobs).toHaveLength(5);
    expect(jobs.every((j) => j.status === "queued" && j.attempts === 0 && j.to.endsWith("@college.edu"))).toBe(true);
    expect((await h.inTenant(() => EmailBatch.findById(r.batchId).lean()))!.recipients).toBe(5);
  });

  it("the same student, drive and template twice creates one job", async () => {
    const driveId = oid();
    const rs = recipients(3);
    await h.inTenant(() => enqueueBatch(base(driveId, rs)));
    const again = await h.inTenant(() => enqueueBatch(base(driveId, [...rs, ...recipients(1)])));
    expect(again).toMatchObject({ queued: 1, alreadyQueued: 3 });
    expect(await h.inTenant(() => EmailJob.countDocuments({ driveId }))).toBe(4);
  });

  it("a second click that adds nobody new leaves no empty batch behind", async () => {
    const driveId = oid();
    const rs = recipients(2);
    await h.inTenant(() => enqueueBatch(base(driveId, rs)));
    const again = await h.inTenant(() => enqueueBatch(base(driveId, rs)));
    expect(again).toEqual({ batchId: null, queued: 0, alreadyQueued: 2 });
    expect(await h.inTenant(() => EmailBatch.countDocuments({ driveId }))).toBe(1);
  });

  it("parallel requests for the same recipients create exactly one job each and never throw", async () => {
    const driveId = oid();
    const rs = recipients(10);
    const results = await Promise.all(Array.from({ length: 4 }, () => h.inTenant(() => enqueueBatch(base(driveId, rs)))));
    expect(results.reduce((n, r) => n + r.queued, 0)).toBe(10);
    expect(await h.inTenant(() => EmailJob.countDocuments({ driveId }))).toBe(10);
  });

  it("is per college: the same ids in another college are separate jobs and invisible here", async () => {
    const driveId = oid();
    const rs = recipients(2);
    const tenantB = String((await Tenant.findOne({ name: "Demo College B" }))!._id);
    await h.inTenant(() => enqueueBatch(base(driveId, rs)));
    const inB = <T>(fn: () => PromiseLike<T>) => runWithTenant(tenantB, async () => await fn());
    const b = await inB(() => enqueueBatch(base(driveId, rs)));
    expect(b.queued).toBe(2);
    expect(await h.inTenant(() => EmailJob.countDocuments({ driveId }))).toBe(2);
    expect(await inB(() => EmailJob.countDocuments({ driveId }))).toBe(2);
  });

  it("retryFailed requeues only the failed jobs of that batch with fresh attempts", async () => {
    const driveId = oid();
    const r = await h.inTenant(() => enqueueBatch(base(driveId, recipients(3))));
    const jobs = await h.inTenant(() => EmailJob.find({ driveId }).sort({ _id: 1 }));
    await h.inTenant(async () => {
      await EmailJob.updateOne({ _id: jobs[0]._id }, { $set: { status: "failed", attempts: 4, lastError: "550 no such user" } });
      await EmailJob.updateOne({ _id: jobs[1]._id }, { $set: { status: "sent", attempts: 1 } });
    });
    expect(await h.inTenant(() => retryFailed(new Types.ObjectId(r.batchId!)))).toBe(1);
    const after = await h.inTenant(() => EmailJob.find({ driveId }).sort({ _id: 1 }).lean());
    expect(after.map((j) => j.status)).toEqual(["queued", "sent", "queued"]);
    expect(after[0]).toMatchObject({ attempts: 0 });
    expect(after[0].lastError).toBeUndefined();
  });
});

describe("shortlist email template", () => {
  it("strips line breaks from the subject so a header cannot be injected", () => {
    expect(cleanSubject("Hello\r\nBcc: evil@x.com")).toBe("Hello Bcc: evil@x.com");
    const e = renderShortlistEmail({ company: "Acme", roleTitle: "SDE", studentName: "Ana", officerName: "Ms K", subject: "Hi\nBcc: x@y.z" });
    expect(e.subject).not.toMatch(/[\r\n]/);
  });
  it("escapes every dynamic value in the HTML and keeps a plain-text version", () => {
    const e = renderShortlistEmail({ company: "A&B <Co>", roleTitle: "SDE", studentName: '<script>alert("x")</script>', officerName: "Ms K", note: "See <b>you</b>\nsoon" });
    expect(e.html).not.toContain("<script>");
    expect(e.html).toContain("A&amp;B &lt;Co&gt;");
    expect(e.html).toContain("See &lt;b&gt;you&lt;/b&gt;<br>soon");
    expect(e.text).toContain("shortlisted for SDE at A&B <Co>");
  });
  it("uses a default subject and omits an empty note", () => {
    const e = renderShortlistEmail({ company: "Acme", roleTitle: "SDE", studentName: "Ana", officerName: "Ms K" });
    expect(e.subject).toBe("You are shortlisted: SDE at Acme");
    expect(e.text).not.toMatch(/\n\n\n/);
  });
});
