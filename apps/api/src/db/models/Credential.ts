import { Schema, model } from "mongoose";
import { tenantPlugin } from "../tenantPlugin";

// Opt-in public proof for ONE verified skill. Payload is minimal on purpose (first name + initial).
const schema = new Schema(
  {
    publicId: { type: String, required: true, unique: true },
    studentSkillId: { type: Schema.Types.ObjectId, ref: "StudentSkill", required: true, index: true },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    payload: { type: Schema.Types.Mixed, required: true },
    signature: { type: String, required: true },
    revokedAt: Date,
  },
  { timestamps: true, minimize: false },
);
schema.plugin(tenantPlugin);
export const VerifiableCredential = model("VerifiableCredential", schema);
