import { Schema, model } from "mongoose";
import { APPEAL_STATUSES } from "@praman/shared";
import { tenantPlugin } from "../tenantPlugin";

// A student's request that an officer make an exception to one academic rule for one drive.
const schema = new Schema(
  {
    driveId: { type: Schema.Types.ObjectId, ref: "Drive", required: true, index: true },
    studentId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    ruleId: { type: String, required: true },
    ruleMessage: { type: String, default: "" }, // what the student was shown when they appealed
    reason: { type: String, required: true },
    status: { type: String, enum: APPEAL_STATUSES, default: "pending", required: true },
    active: { type: Boolean, default: true }, // false once withdrawn, so the student may file again
    decidedBy: String,
    decidedByName: String,
    decidedAt: Date,
    decisionNote: String,
  },
  { timestamps: true },
);
// One appeal per student per drive (a withdrawn one does not count).
schema.index({ tenantId: 1, driveId: 1, studentId: 1 }, { unique: true, partialFilterExpression: { active: true } });
schema.plugin(tenantPlugin);
export const Appeal = model("Appeal", schema);
