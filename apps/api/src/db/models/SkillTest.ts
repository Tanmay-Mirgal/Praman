import { Schema, model } from "mongoose";
import { tenantPlugin } from "../tenantPlugin";

// One attempt at the AI skill test. The answers live only here until the attempt ends.
const schema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    skill: { type: String, required: true },
    attemptNo: { type: Number, default: 1 },
    questions: [{ _id: false, text: String, code: String, options: [String], answerIndex: Number, explanation: String }],
    answers: [Number],
    // prepared (paper written ahead of time, clock not started) -> in_progress -> passed | failed (graded)
    // | violated (left full screen or switched tab) | expired (ran out of time)
    status: { type: String, enum: ["prepared", "in_progress", "passed", "failed", "violated", "expired"], default: "in_progress", index: true },
    correct: Number,
    total: Number,
    percent: Number,
    violation: { _id: false, reason: String, at: Date },
    source: { type: String, enum: ["ai", "template"], default: "ai" },
    startedAt: { type: Date, default: Date.now },
    expiresAt: { type: Date, required: true },
    completedAt: Date,
  },
  { timestamps: true },
);
schema.plugin(tenantPlugin);
export const SkillTest = model("SkillTest", schema);
