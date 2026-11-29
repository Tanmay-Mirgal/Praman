import "express-async-errors";
import { Router } from "express";
import { Drive, EmailBatch, EmailJob, User } from "../../db/models";
import { requireAuth } from "../../middleware/auth";
import { requireRole } from "../../middleware/rbac";
import { notFound, parseObjectId } from "../../util/errors";
import { append } from "../audit/audit";
import { emailConfigured, mailFrom } from "./mailer";
import { batchesForDrive, retryFailed } from "./queue";

export const emailRouter = Router();
emailRouter.use(["/email", "/email-batches", "/drives/:id/email-batches"], requireAuth, requireRole("officer"));

// Whether mail is set up. Never returns credentials.
emailRouter.get("/email/status", (_req, res) => {
  res.json({ configured: emailConfigured(), from: emailConfigured() ? mailFrom() || null : null });
});

emailRouter.get("/drives/:id/email-batches", async (req, res) => {
  const drive = await Drive.findById(parseObjectId(req.params.id, "Drive"));
  if (!drive) throw notFound("Drive");
  const failed = await EmailJob.find({ driveId: drive._id, status: "failed" }).select("studentId").lean();
  const users = await User.find({ _id: { $in: failed.map((j) => j.studentId) } }).select("name").lean();
  const names = new Map(users.map((u) => [String(u._id), u.name]));
  res.json({ batches: await batchesForDrive(drive._id, (studentId) => names.get(studentId) ?? "Student") });
});

emailRouter.post("/email-batches/:id/retry-failed", async (req, res) => {
  const batch = await EmailBatch.findById(parseObjectId(req.params.id, "Batch"));
  if (!batch) throw notFound("Batch");
  const retried = await retryFailed(batch._id);
  await append(req.user!.id, "email.retry_failed", { batchId: String(batch._id), retried });
  res.json({ retried });
});
