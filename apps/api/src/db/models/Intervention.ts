import { Schema, model } from "mongoose";
import { tenantPlugin } from "../tenantPlugin";

// A training session an officer plans for students who cannot yet prove a skill. The baseline is taken when it is created.
const schema = new Schema(
  {
    skill: { type: String, required: true },
    studentIds: { type: [Schema.Types.ObjectId], default: [] },
    plannedFor: { type: Date, required: true },
    note: { type: String, default: "" },
    status: { type: String, enum: ["planned", "completed"], default: "planned", required: true },
    completedAt: Date,
    createdBy: { type: String, required: true },
    baseline: {
      _id: false,
      type: { at: Date, verifiedIds: [String], applied: Number, shortlisted: Number },
      required: true,
    },
  },
  { timestamps: true },
);
schema.index({ tenantId: 1, createdAt: -1 });
schema.plugin(tenantPlugin);
export const Intervention = model("Intervention", schema);
