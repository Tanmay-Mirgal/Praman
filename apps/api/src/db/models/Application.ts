import { Schema, model } from "mongoose";
import { STAGES } from "@praman/shared";
import { tenantPlugin } from "../tenantPlugin";

const schema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    driveId: { type: Schema.Types.ObjectId, ref: "Drive", required: true, index: true },
    stage: { type: String, enum: STAGES, default: "applied", required: true },
    stageHistory: [{ _id: false, stage: { type: String, enum: STAGES }, at: Date, by: String, note: String }],
    feedback: [{ _id: false, by: String, byName: String, text: String, at: Date }],
    offer: { _id: false, ctc: Number, status: { type: String, enum: ["offered", "accepted", "declined"] } },
  },
  { timestamps: true },
);
schema.index({ tenantId: 1, userId: 1, driveId: 1 }, { unique: true });
schema.plugin(tenantPlugin);
export const Application = model("Application", schema);
