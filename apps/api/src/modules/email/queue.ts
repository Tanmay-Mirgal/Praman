import { Types } from "mongoose";
import { batchProgress, emailJobKey, type EmailJobStatus } from "@praman/shared";
import { getTenantId } from "../../db/context";
import { EmailBatch, EmailJob } from "../../db/models";

export interface Recipient {
  studentId: Types.ObjectId;
  applicationId?: Types.ObjectId;
  appealId?: Types.ObjectId;
  slotId?: Types.ObjectId;
  /** Overrides the batch template for this one job (interview emails are one per slot, so a reschedule is not "already queued"). */
  templateType?: string;
  to: string;
}

/**
 * Saves one job per recipient and returns only after they are stored. A recipient who already has a job for this drive
 * and template (an earlier click, a retry, a parallel request) is counted as `alreadyQueued` and gets nothing new.
 */
export async function enqueueBatch(p: { driveId: Types.ObjectId; createdBy: string; templateType: string; subject: string; note: string; recipients: Recipient[] }): Promise<{ batchId: string | null; queued: number; alreadyQueued: number }> {
  const tenantId = getTenantId()!;
  const batch = await EmailBatch.create({ driveId: p.driveId, createdBy: p.createdBy, templateType: p.templateType, subject: p.subject, note: p.note, recipients: 0 });
  let queued = 0;
  let alreadyQueued = 0;
  for (const r of p.recipients) {
    const tt = r.templateType ?? p.templateType;
    const key = emailJobKey({ tenantId, driveId: String(p.driveId), studentId: String(r.studentId), templateType: tt });
    try {
      const res = await EmailJob.updateOne(
        { driveId: p.driveId, studentId: r.studentId, templateType: tt },
        { $setOnInsert: { batchId: batch._id, ...(r.applicationId ? { applicationId: r.applicationId } : {}), ...(r.appealId ? { appealId: r.appealId } : {}), ...(r.slotId ? { slotId: r.slotId } : {}), key, to: r.to, status: "queued", attempts: 0, availableAt: new Date() } },
        { upsert: true },
      );
      if (res.upsertedCount) queued++;
      else alreadyQueued++;
    } catch (e) {
      if ((e as { code?: number }).code !== 11000) throw e; // a parallel request created it between our check and insert
      alreadyQueued++;
    }
  }
  if (queued === 0) {
    await EmailBatch.deleteOne({ _id: batch._id }); // nothing new: no empty batch on the dashboard
    return { batchId: null, queued, alreadyQueued };
  }
  await EmailBatch.updateOne({ _id: batch._id }, { $set: { recipients: queued } });
  return { batchId: String(batch._id), queued, alreadyQueued };
}

/** Failed jobs of one batch go back to the queue with a fresh set of attempts. Returns how many. */
export async function retryFailed(batchId: Types.ObjectId): Promise<number> {
  const res = await EmailJob.updateMany({ batchId, status: "failed" }, { $set: { status: "queued", attempts: 0, availableAt: new Date() }, $unset: { lockedAt: 1, lockedBy: 1, lastError: 1 } });
  return res.modifiedCount;
}

/** Newest batches of a drive with live progress and each failed recipient's reason. */
export async function batchesForDrive(driveId: Types.ObjectId, nameOf: (studentId: string) => string) {
  const batches = await EmailBatch.find({ driveId }).sort({ createdAt: -1 }).limit(20).lean();
  const jobs = await EmailJob.find({ batchId: { $in: batches.map((b) => b._id) } }).lean();
  return batches.map((b) => {
    const mine = jobs.filter((j) => String(j.batchId) === String(b._id));
    return {
      id: String(b._id),
      createdAt: b.createdAt,
      subject: b.subject,
      progress: batchProgress(mine.map((j) => j.status as EmailJobStatus)),
      failed: mine.filter((j) => j.status === "failed").map((j) => ({ jobId: String(j._id), name: nameOf(String(j.studentId)), to: j.to ?? "", reason: j.lastError ?? "Unknown error", attempts: j.attempts })),
    };
  });
}
