import { Schema, model } from "mongoose";
import { tenantPlugin } from "../tenantPlugin";

// One email to one student. Saved before the officer gets a 202; the worker claims it atomically.
const schema = new Schema(
  {
    batchId: { type: Schema.Types.ObjectId, ref: "EmailBatch", required: true, index: true },
    driveId: { type: Schema.Types.ObjectId, ref: "Drive", required: true },
    studentId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    applicationId: { type: Schema.Types.ObjectId, ref: "Application" },
    slotId: { type: Schema.Types.ObjectId, ref: "InterviewSlot" }, // set for interview-scheduled emails
    appealId: { type: Schema.Types.ObjectId, ref: "Appeal" }, // set for appeal decision notices
    templateType: { type: String, required: true },
    key: { type: String, required: true }, // human-readable idempotency key (the unique index below enforces it)
    to: { type: String, default: "" },
    status: { type: String, enum: ["queued", "processing", "sent", "failed"], default: "queued" },
    attempts: { type: Number, default: 0 },
    availableAt: { type: Date, default: Date.now },
    lockedAt: Date,
    lockedBy: String,
    sentAt: Date,
    messageId: String,
    lastError: String,
  },
  { timestamps: true },
);
// Double-clicking Approve, or retrying a batch, can never create a second email for the same student.
schema.index({ tenantId: 1, driveId: 1, studentId: 1, templateType: 1 }, { unique: true });
schema.index({ status: 1, availableAt: 1 });
schema.plugin(tenantPlugin);
export const EmailJob = model("EmailJob", schema);
