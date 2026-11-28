import { Schema, model } from "mongoose";
import { tenantPlugin } from "../tenantPlugin";

const schema = new Schema(
  {
    version: { type: Number, required: true },
    definition: { type: Schema.Types.Mixed, required: true },
    publishedBy: { type: Schema.Types.ObjectId, ref: "User" },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true, minimize: false },
);
schema.index({ tenantId: 1, version: 1 }, { unique: true });
schema.plugin(tenantPlugin);
export const RuleSet = model("RuleSet", schema);
