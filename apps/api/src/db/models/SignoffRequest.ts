import { Schema, model } from "mongoose";
import { SIGNOFF_STATUSES } from "@praman/shared";
import { tenantPlugin } from "../tenantPlugin";

// A student's request that a placement officer review and sign off one skill.
const schema = new Schema(
  {
    studentId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    skill: { type: String, required: true },
    skillKey: { type: String, required: true }, // normalised skill name, for the one-pending-request rule
    note: { type: String, default: "" },
    status: { type: String, enum: SIGNOFF_STATUSES, default: "pending", required: true },
    decidedBy: { type: String },
    decidedByName: { type: String },
    decidedAt: Date,
    decisionNote: { type: String },
  },
  { timestamps: true },
);
// A student has at most one open request per skill; decided or withdrawn ones do not block a new ask.
schema.index({ tenantId: 1, studentId: 1, skillKey: 1 }, { unique: true, partialFilterExpression: { status: "pending" } });
schema.index({ tenantId: 1, status: 1, createdAt: -1 });
schema.plugin(tenantPlugin);
export const SignoffRequest = model("SignoffRequest", schema);
