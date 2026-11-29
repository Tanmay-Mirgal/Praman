import { Schema, model } from "mongoose";
import { tenantPlugin } from "../tenantPlugin";

/**
 * LEGACY. Attempts from the retired practice drive. Nothing writes to this collection any more; it is only read so that
 * earlier scores keep counting toward skill verification, and it is exported / erased with the rest of a student's data.
 * New attempts live in the AI Mock Interview collections (see AiMock.ts).
 */
const attemptSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    roleTitle: String,
    attemptNo: { type: Number, default: 1 },
    rounds: { type: Schema.Types.Mixed, default: {} },
    report: Schema.Types.Mixed,
    status: { type: String, default: "in_progress" },
    completedAt: Date,
  },
  { timestamps: true, minimize: false, strict: false },
);
attemptSchema.plugin(tenantPlugin);
export const MockAttempt = model("MockAttempt", attemptSchema);
