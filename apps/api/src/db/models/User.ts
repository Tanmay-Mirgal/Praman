import { Schema, model } from "mongoose";
import { ROLES } from "@praman/shared";
import { tenantPlugin } from "../tenantPlugin";

const schema = new Schema(
  {
    role: { type: String, enum: ROLES, required: true },
    name: { type: String, required: true },
    email: { type: String, lowercase: true, unique: true, sparse: true },
    passwordHash: String,
    githubLogin: String,
    githubId: { type: Number, unique: true, sparse: true },
    githubTokenEnc: String, // unused: the token lives only in the encrypted session claim (see DECISIONS.md)
    consentAt: Date,
    consentRevokedAt: Date,
    cgpa: Number,
    backlogs: Number,
    branch: String,
    gender: String, // synthetic attribute for the fairness demo
    isSynthetic: { type: Boolean, default: false },
  },
  { timestamps: true },
);
schema.plugin(tenantPlugin);
export const User = model("User", schema);
