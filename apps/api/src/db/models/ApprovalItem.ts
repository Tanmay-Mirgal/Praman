import { Schema, model } from "mongoose";
import { tenantPlugin } from "../tenantPlugin";

const schema = new Schema(
  {
    kind: {
      type: String,
      enum: ["viva_grade", "jd_skills", "low_confidence", "attestation", "interview_questions", "at_risk_review", "drive_slot"],
      required: true,
    },
    refId: { type: Schema.Types.ObjectId, required: true },
    payload: { type: Schema.Types.Mixed, default: {} },
    status: { type: String, enum: ["pending", "approved", "rejected"], default: "pending" },
    decidedBy: { type: Schema.Types.ObjectId, ref: "User" },
    note: String,
  },
  { timestamps: true, minimize: false },
);
schema.plugin(tenantPlugin);
export const ApprovalItem = model("ApprovalItem", schema);
