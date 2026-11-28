import { Schema, model } from "mongoose";
import { tenantPlugin } from "../tenantPlugin";

const schema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    studentSkillId: { type: Schema.Types.ObjectId, ref: "StudentSkill", required: true },
    snippets: [{ _id: false, filePath: String, commitSha: String, text: String }],
    questions: [{ _id: false, id: String, text: String, snippetIndex: Number }],
    answers: [{ _id: false, questionId: String, text: String }],
    grades: [
      {
        _id: false,
        questionId: String,
        score: Number,
        quotes: [String],
        confidence: Number,
        rationale: String,
        quoteValid: Boolean,
      },
    ],
    status: {
      type: String,
      enum: ["generated", "answered", "graded", "passed_pending_review", "failed", "needs_review"],
      default: "generated",
    },
    graderModel: String,
    promptHash: String,
  },
  { timestamps: true },
);
schema.plugin(tenantPlugin);
export const VivaSession = model("VivaSession", schema);
