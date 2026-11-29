import { Schema, model } from "mongoose";
import { tenantPlugin } from "../tenantPlugin";

// Legacy roles (mentor, recruiter) can still exist in old data; they simply cannot sign in any more.
const schema = new Schema(
  {
    role: { type: String, required: true },
    name: { type: String, required: true },
    email: { type: String, lowercase: true, unique: true, sparse: true },
    passwordHash: String,
    githubLogin: String,
    githubId: { type: Number, unique: true, sparse: true },
    githubTokenEnc: String, // legacy and unused: the GitHub token now lives in Better Auth's ba_account row, encrypted
    consentAt: Date,
    consentRevokedAt: Date,
    // The student lets their college's placement officers see a summary of their latest mock interview (default: no).
    shareMockSummary: { type: Boolean, default: false },
    // Public proof links issued at or before this moment no longer work.
    shareRevokedAt: Date,
    // Officer-confirmed academic records (what eligibility uses).
    cgpa: Number,
    backlogs: Number,
    academicConfirmedAt: Date,
    academicConfirmedBy: { type: Schema.Types.ObjectId, ref: "User" },
    // Student-entered values: shown to the officer, never used as confirmed records.
    selfCgpa: Number,
    selfBacklogs: Number,
    collegeEmail: { type: String, lowercase: true },
    branch: String,
    gradYear: Number,
    targetRole: String, // free text: common role or custom
    onboardingDone: { type: Boolean, default: false },
    isSynthetic: { type: Boolean, default: false },
    batchYear: Number,
    targetRoleId: { type: Schema.Types.ObjectId, ref: "Role" }, // legacy
    erasedAt: Date, // DPDP erasure: personal fields removed, record kept so decisions stay replayable
  },
  { timestamps: true, strict: false },
);
schema.plugin(tenantPlugin);
export const User = model("User", schema);
