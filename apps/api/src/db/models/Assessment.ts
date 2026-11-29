import { Schema, model } from "mongoose";
import { tenantPlugin } from "../tenantPlugin";

// One bundle (several skills) or drive-qualifier attempt. Answer keys live only here until the attempt ends.
const schema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    kind: { type: String, enum: ["bundle", "qualifier"], required: true },
    bundleId: String,
    driveId: { type: Schema.Types.ObjectId, ref: "Drive" },
    skills: { type: [String], default: [] },
    questions: [{ _id: false, skill: String, text: String, code: String, options: [String], answerIndex: Number, explanation: String }],
    answers: [Number],
    // prepared (paper written ahead, clock not started) -> in_progress -> passed | failed | violated | expired
    status: { type: String, enum: ["prepared", "in_progress", "passed", "failed", "violated", "expired"], default: "prepared", index: true },
    perSkill: [{ _id: false, skill: String, correct: Number, total: Number, passed: Boolean }],
    percent: Number,
    passedSkills: { type: [String], default: [] },
    violation: { _id: false, reason: String, at: Date },
    minutes: Number,
    startedAt: Date,
    expiresAt: Date,
    completedAt: Date,
  },
  { timestamps: true },
);
schema.plugin(tenantPlugin);
export const Assessment = model("Assessment", schema);
