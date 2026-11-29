import { Schema, model } from "mongoose";
import { LEGACY_STAGES, STAGES } from "@praman/shared";
import { tenantPlugin } from "../tenantPlugin";

const ALL_STAGES = [...STAGES, ...LEGACY_STAGES];

const schema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    driveId: { type: Schema.Types.ObjectId, ref: "Drive", required: true, index: true },
    stage: { type: String, enum: ALL_STAGES, default: "applied", required: true },
    stageHistory: [{ _id: false, stage: { type: String, enum: ALL_STAGES }, at: Date, by: String, note: String }],
    feedback: [{ _id: false, by: String, byName: String, text: String, at: Date }],
    offer: { _id: false, ctc: Number, status: { type: String, enum: ["offered", "accepted", "declined"] } },
    // What the student saw when applying, for decision history.
    verdictAtApply: String,
    // The weighted match when the student applied (absent on older applications).
    match: { _id: false, score: Number, bucket: String, at: Date },
    decisionId: { type: Schema.Types.ObjectId, ref: "Decision" },
    // The proposed shortlist entry is stored so the officer's approval is traceable to its reasons.
    proposal: { _id: false, score: Number, reasons: [String], proposedAt: Date },
  },
  { timestamps: true },
);
schema.index({ tenantId: 1, userId: 1, driveId: 1 }, { unique: true });
schema.plugin(tenantPlugin);
export const Application = model("Application", schema);
