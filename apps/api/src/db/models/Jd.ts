import { Schema, model } from "mongoose";
import { tenantPlugin } from "../tenantPlugin";

const schema = new Schema(
  {
    title: { type: String, required: true },
    text: { type: String, required: true },
    extractedSkills: { type: [Schema.Types.ObjectId], ref: "Skill", default: [] },
    status: { type: String, enum: ["pending", "approved", "rejected"], default: "pending" },
  },
  { timestamps: true },
);
schema.plugin(tenantPlugin);
export const Jd = model("Jd", schema);
