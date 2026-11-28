import { Schema, model } from "mongoose";
import { tenantPlugin } from "../tenantPlugin";

const schema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    driveId: { type: Schema.Types.ObjectId, ref: "Drive", required: true, index: true },
    ruleSetId: { type: Schema.Types.ObjectId, ref: "RuleSet", required: true },
    ruleVersion: { type: Number, required: true },
    inputSnapshot: { type: Schema.Types.Mixed, required: true },
    inputHash: { type: String, required: true },
    eligible: { type: Boolean, required: true },
    reasons: [{ _id: false, ruleId: String, message: String, passed: Boolean }],
    overrideReason: String, // e.g. "appeal_upheld"
    supersedesId: { type: Schema.Types.ObjectId, ref: "Decision" },
  },
  { timestamps: true, minimize: false },
);
schema.plugin(tenantPlugin);
export const Decision = model("Decision", schema);
