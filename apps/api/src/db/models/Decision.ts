import { Schema, model } from "mongoose";
import { tenantPlugin } from "../tenantPlugin";

// Decision history: each eligibility result a student acted on is recorded with its inputs.
const schema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    driveId: { type: Schema.Types.ObjectId, ref: "Drive", required: true, index: true },
    ruleSetId: { type: Schema.Types.ObjectId }, // legacy
    ruleVersion: Number, // legacy
    inputSnapshot: { type: Schema.Types.Mixed, required: true },
    inputHash: { type: String, required: true },
    eligible: { type: Boolean, required: true },
    verdict: String,
    reasons: { type: [Schema.Types.Mixed], default: [] },
    overrideReason: String,
    supersedesId: { type: Schema.Types.ObjectId, ref: "Decision" },
  },
  { timestamps: true, minimize: false },
);
schema.plugin(tenantPlugin);
export const Decision = model("Decision", schema);
