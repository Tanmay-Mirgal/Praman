import { Schema, model } from "mongoose";
import { tenantPlugin } from "../tenantPlugin";

const schema = new Schema(
  {
    company: { type: String, required: true },
    roleTitle: { type: String, required: true },
    date: { type: Date, required: true },
    ruleSetId: { type: Schema.Types.ObjectId, ref: "RuleSet", required: true },
  },
  { timestamps: true },
);
schema.plugin(tenantPlugin);
export const Drive = model("Drive", schema);
