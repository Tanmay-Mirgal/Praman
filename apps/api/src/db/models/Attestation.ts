import { Schema, model } from "mongoose";
import { tenantPlugin } from "../tenantPlugin";

const schema = new Schema(
  {
    studentSkillId: { type: Schema.Types.ObjectId, ref: "StudentSkill", required: true, index: true },
    mentorId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    note: { type: String, required: true },
  },
  { timestamps: true },
);
schema.plugin(tenantPlugin);
export const Attestation = model("Attestation", schema);
