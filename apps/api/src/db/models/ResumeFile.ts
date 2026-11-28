import { Schema, model } from "mongoose";
import { tenantPlugin } from "../tenantPlugin";

// The uploaded PDF itself. Only the owner and officers of the same college can read it (enforced in the routes).
const schema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    filename: { type: String, required: true },
    size: { type: Number, required: true },
    data: { type: Buffer, required: true },
  },
  { timestamps: true },
);
schema.index({ tenantId: 1, userId: 1 }, { unique: true });
schema.plugin(tenantPlugin);
export const ResumeFile = model("ResumeFile", schema);
