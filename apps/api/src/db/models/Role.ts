import { Schema, model } from "mongoose";

// Target career role (not to be confused with user roles).
const schema = new Schema(
  {
    title: { type: String, required: true, unique: true },
    requiredSkillIds: { type: [Schema.Types.ObjectId], ref: "Skill", default: [] },
  },
  { timestamps: true },
);
export const TargetRole = model("Role", schema);
