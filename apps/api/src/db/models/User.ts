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
    category: String, // synthetic attribute (fairness: gender, category, branch)
    batchYear: Number,
    isPreviousBatch: { type: Boolean, default: false }, // past batch: used for outcomes/forecasting only
    targetRoleId: { type: Schema.Types.ObjectId, ref: "Role" },
    higherStudies: { type: Boolean, default: false },
    erasedAt: Date, // DPDP erasure: personal fields removed, record kept only so decisions stay replayable
    atRiskConfirmedAt: Date, // set only by an officer; never inferred by the model alone
    mentorId: { type: Schema.Types.ObjectId, ref: "User" },
    // Previous-batch alumni only: recorded outcome + the features they had at the time (training data for forecasts)
    pastOutcome: { _id: false, placed: Boolean, ctc: Number },
    pastFeatures: { _id: false, coverage: Number, mock: Number, confidence: Number },
  },
  { timestamps: true },
);
schema.plugin(tenantPlugin);
export const User = model("User", schema);
