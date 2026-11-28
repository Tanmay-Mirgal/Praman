import { Schema, model } from "mongoose";
import { tenantPlugin } from "../tenantPlugin";

const schema = new Schema(
  {
    decisionId: { type: Schema.Types.ObjectId, ref: "Decision", required: true },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    reason: { type: String, required: true },
    status: { type: String, enum: ["open", "upheld", "rejected"], default: "open" },
    officerNote: String,
  },
  { timestamps: true },
);
schema.plugin(tenantPlugin);
export const Appeal = model("Appeal", schema);
