import { Schema, model } from "mongoose";
import { tenantPlugin } from "../tenantPlugin";

// What this college's published drives asked for in one ISO week. Skill counts are an array (skill names contain dots, which are not valid Mongo keys).
const schema = new Schema(
  {
    week: { type: String, required: true }, // e.g. "2026-W49"
    total: { type: Number, required: true }, // published drives that week
    skills: { type: [{ _id: false, skill: String, drives: Number }], default: [] },
    recordedAt: { type: Date, default: Date.now },
  },
  { timestamps: false },
);
schema.index({ tenantId: 1, week: 1 }, { unique: true });
schema.plugin(tenantPlugin);
export const DemandSnapshot = model("DemandSnapshot", schema);
