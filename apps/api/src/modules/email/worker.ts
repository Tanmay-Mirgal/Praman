import { randomUUID } from "node:crypto";
import { afterAttempt, classifySmtpError, EMAIL_QUEUE } from "@praman/shared";
import { config } from "../../config";
import { runWithTenant } from "../../db/context";
import { unscoped } from "../../db/tenantPlugin";
import { buildIcs } from "@praman/shared";
import { Appeal, Application, EmailBatch, EmailJob, Drive, InterviewSlot, User } from "../../db/models";
import { googleLinkFor, slotEvent } from "../drives/interviewCalendar";
import { emailConfigured, getTransport, mailFrom } from "./mailer";
import { APPEAL_TEMPLATE, isInterviewTemplate, renderAppealEmail, renderInterviewEmail, renderShortlistEmail } from "./templates";

type JobDoc = InstanceType<typeof EmailJob>;
const workerId = randomUUID().slice(0, 8);

/**
 * Takes back jobs whose worker died (still "processing" long after they were claimed). Cross-college on purpose: this
 * and the claim are the only reads that are not scoped to one college, and each job is then handled inside its own.
 */
export async function recoverStale(now: Date = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - EMAIL_QUEUE.staleLockMs);
  const res = await unscoped(EmailJob.updateMany({ status: "processing", lockedAt: { $lte: cutoff } }, { $set: { status: "queued", availableAt: now }, $unset: { lockedAt: 1, lockedBy: 1 } }));
  return res.modifiedCount;
}

/** One atomic step: a queued job becomes "processing" for exactly one worker, and its attempt count goes up. */
async function claimOne(now: Date): Promise<JobDoc | null> {
  return unscoped(EmailJob.findOneAndUpdate({ status: "queued", availableAt: { $lte: now } }, { $set: { status: "processing", lockedAt: now, lockedBy: workerId }, $inc: { attempts: 1 } }, { sort: { availableAt: 1 }, new: true }));
}

const messageIdFor = (jobId: unknown) => `<praman-${String(jobId)}@${(mailFrom().split("@").pop() ?? "praman.local").replace(/[^\w.-]/g, "")}>`;

async function settle(job: JobDoc, patch: Record<string, unknown>): Promise<void> {
  await EmailJob.updateOne({ _id: job._id, status: "processing", lockedBy: workerId }, { $set: patch, $unset: { lockedAt: 1, lockedBy: 1 } });
}

/** Sends one claimed job. Never throws: every outcome ends in a saved status. Recipient addresses are never logged. */
async function processJob(job: JobDoc, now: Date): Promise<"sent" | "failed" | "retried"> {
  return runWithTenant(String((job as unknown as { tenantId: unknown }).tenantId), async () => {
    const fail = async (reason: string) => {
      await settle(job, { status: "failed", lastError: reason });
      return "failed" as const;
    };
    const isAppeal = job.templateType === APPEAL_TEMPLATE;
    const isInterview = isInterviewTemplate(job.templateType);
    const [batch, drive, app, appeal, student, slot] = await Promise.all([EmailBatch.findById(job.batchId).lean(), Drive.findById(job.driveId).lean(), isAppeal ? null : Application.findById(job.applicationId).lean(), isAppeal ? Appeal.findById(job.appealId).lean() : null, User.findById(job.studentId).lean(), isInterview && job.slotId ? InterviewSlot.findById(job.slotId).lean() : null]);
    if (!batch || !drive) return fail("The shortlist this email belonged to no longer exists");
    if (!student || student.erasedAt) return fail("The student's record was erased");
    if (isInterview) {
      if (!slot || slot.status !== "confirmed" || !app || app.stage !== "interview_scheduled") return fail("This interview was cancelled or changed before the email went out");
    } else if (isAppeal ? !appeal || !["accepted", "rejected"].includes(appeal.status) : !app || !["shortlisted", "interview_scheduled"].includes(app.stage)) return fail(isAppeal ? "The appeal is no longer decided" : "The student is no longer shortlisted for this drive");
    if (!job.to) return fail("No email address on record");
    const officer = await User.findById(batch.createdBy).lean();
    const officerName = officer?.name ?? "Placement Cell";
    let invite: { method: "REQUEST"; content: string } | undefined;
    let mail: { subject: string; text: string; html: string };
    if (isInterview) {
      const sender = (mailFrom().match(/<([^>]+)>/)?.[1] ?? mailFrom()).trim();
      invite = { method: "REQUEST", content: buildIcs([slotEvent(slot!, drive, { organizer: { name: officerName, email: sender }, attendee: { name: student.name, email: job.to } })], { method: "REQUEST" }) };
      mail = renderInterviewEmail({ company: drive.company, roleTitle: drive.roleTitle, studentName: student.name, officerName, start: slot!.start, end: slot!.end, interviewer: slot!.interviewer ?? "", meetingUrl: slot!.meetingUrl ?? "", googleCalendarUrl: googleLinkFor(slot!, drive), timeZone: config.displayTimeZone, rescheduled: (slot!.sequence ?? 0) > 0 });
    } else if (isAppeal) mail = renderAppealEmail({ company: drive.company, roleTitle: drive.roleTitle, studentName: student.name, officerName, accepted: appeal!.status === "accepted", note: appeal!.decisionNote ?? "" });
    else mail = renderShortlistEmail({ company: drive.company, roleTitle: drive.roleTitle, studentName: student.name, officerName, note: batch.note ?? "", subject: batch.subject });
    const messageId = messageIdFor(job._id);
    try {
      await getTransport().sendMail({ from: mailFrom(), to: job.to, replyTo: officer?.email && !officer.email.endsWith("@erased.invalid") ? officer.email : undefined, subject: mail.subject, text: mail.text, html: mail.html, messageId, ...(invite ? { icalEvent: invite } : {}) });
      await settle(job, { status: "sent", sentAt: now, messageId });
      await EmailJob.updateOne({ _id: job._id }, { $unset: { lastError: 1 } });
      return "sent";
    } catch (e) {
      const failure = classifySmtpError(e);
      const next = afterAttempt(job, failure, now);
      if (next.status === "queued") {
        await settle(job, { status: "queued", availableAt: next.availableAt, lastError: next.error });
        return "retried";
      }
      await settle(job, { status: "failed", lastError: next.error });
      return "failed";
    }
  });
}

/** One pass: recover stale locks, then work through every due job with bounded concurrency. `now` is injectable for tests. */
export async function runOnce(now: Date = new Date()): Promise<{ claimed: number; sent: number; failed: number; retried: number }> {
  const stats = { claimed: 0, sent: 0, failed: 0, retried: 0 };
  if (!emailConfigured()) return stats; // nothing is claimed, so every job stays queued until mail is set up
  await recoverStale(now);
  await Promise.all(
    Array.from({ length: EMAIL_QUEUE.concurrency }, async () => {
      for (;;) {
        const job = await claimOne(now);
        if (!job) return;
        stats.claimed++;
        stats[await processJob(job, now)]++;
      }
    }),
  );
  return stats;
}

let timer: NodeJS.Timeout | undefined;
let running = false;

export function startEmailWorker(intervalMs = config.smtp.workerIntervalMs): void {
  if (timer) return;
  timer = setInterval(() => {
    if (running) return;
    running = true;
    runOnce()
      .catch((e) => console.error("[email-worker]", e instanceof Error ? e.message : "failed"))
      .finally(() => (running = false));
  }, intervalMs);
  timer.unref();
}

export function stopEmailWorker(): void {
  if (timer) clearInterval(timer);
  timer = undefined;
}
