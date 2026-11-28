import { Schema, model } from "mongoose";
import { tenantPlugin } from "../tenantPlugin";

const questionSchema = new Schema(
  {
    kind: { type: String, enum: ["aptitude", "machine"], required: true, index: true },
    topic: { type: String, required: true },
    text: { type: String, required: true },
    options: { type: [String], default: [] }, // aptitude
    answerIndex: Number, // aptitude
    // machine: student writes `function <fnName>(...)`; tests run in a browser worker
    fnName: String,
    starter: String,
    tests: [{ _id: false, args: Schema.Types.Mixed, expected: Schema.Types.Mixed }],
    points: { type: Number, default: 1 },
    status: { type: String, enum: ["approved", "pending"], default: "approved" },
  },
  { timestamps: true, minimize: false },
);
questionSchema.plugin(tenantPlugin);
export const MockQuestion = model("MockQuestion", questionSchema);

const attemptSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    roleId: { type: Schema.Types.ObjectId, ref: "Role" },
    roleTitle: String,
    attemptNo: { type: Number, default: 1 },
    aptitudeIds: [Schema.Types.ObjectId],
    machineIds: [Schema.Types.ObjectId],
    interview: {
      _id: false,
      questions: [{ _id: false, text: String, topic: String }],
      answers: [String],
      grades: [{ _id: false, score: Number, weakTopics: [String], feedback: String }],
      reviewStatus: { type: String, enum: ["pending", "approved", "rejected"], default: "pending" },
    },
    rounds: { type: Schema.Types.Mixed, default: {} }, // {aptitude, machine, interview} raw scoring detail
    report: Schema.Types.Mixed,
    status: { type: String, enum: ["in_progress", "completed"], default: "in_progress" },
    completedAt: Date,
  },
  { timestamps: true, minimize: false },
);
attemptSchema.plugin(tenantPlugin);
export const MockAttempt = model("MockAttempt", attemptSchema);
