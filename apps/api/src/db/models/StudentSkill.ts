import { Schema, model } from "mongoose";
import { SKILL_SOURCES, SKILL_STATES } from "@praman/shared";
import { tenantPlugin } from "../tenantPlugin";

const schema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    skillId: { type: Schema.Types.ObjectId, ref: "Skill", required: true },
    state: { type: String, enum: SKILL_STATES, default: "claimed", required: true },
    verifiedAt: Date,
    expiresAt: Date,
    confidence: Number,
    confidenceFactors: { type: Schema.Types.Mixed, default: undefined },
    coherenceFlags: { type: Schema.Types.Mixed, default: undefined },
    source: { type: String, enum: SKILL_SOURCES, default: "manual" },
  },
  { timestamps: true },
);
schema.index({ tenantId: 1, userId: 1, skillId: 1 }, { unique: true });
schema.plugin(tenantPlugin);
export const StudentSkill = model("StudentSkill", schema);
