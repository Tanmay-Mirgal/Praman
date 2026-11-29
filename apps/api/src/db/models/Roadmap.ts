import { Schema, model } from "mongoose";
import { tenantPlugin } from "../tenantPlugin";

const topic = new Schema({ key: String, title: String, done: { type: Boolean, default: false } }, { _id: false });
const resource = new Schema(
  { title: String, url: String, kind: String, provider: String, verified: { type: Boolean, default: false } },
  { _id: false },
);

const milestone = new Schema({
  key: { type: String, required: true },
  skill: { type: String, required: true },
  evidenceState: { type: String, enum: ["no_evidence_yet", "self_declared", "has_evidence"], required: true },
  whyItMatters: { type: String, required: true },
  evidenceUsed: { type: [String], default: [] }, // human-readable lines taken from the profile
  task: { _id: false, title: String, deliverable: String },
  completionCheck: { type: String, required: true },
  done: { type: Boolean, default: false },
  doneAt: Date,
  level: { type: String, default: "beginner" }, // beginner = starting from scratch, deepen = extending existing work
  // Set only by the server after a repository the student owns passed the proof rule. Ticking `done` never sets it.
  proof: { type: new Schema({ kind: String, repoFullName: String, at: Date }, { _id: false }), default: undefined },
  topics: { type: [topic], default: [] },
  resources: { type: [resource], default: [] },
});

const schema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    status: { type: String, enum: ["ready", "failed"], required: true },
    error: String,
    targetRole: String,
    summary: String,
    // "ai" = a live model call, "cache" = a stored earlier model answer, "template" = Praman's offline template (no model).
    source: { type: String, enum: ["ai", "cache", "template"] },
    model: String,
    fingerprint: String,
    // The resources agent runs after the roadmap is saved: "pending" while it works, "ready" or "partial" (fixed links only) after.
    resourcesStatus: { type: String, enum: ["pending", "ready", "partial"], default: "partial" },
    milestones: [milestone],
    // Practice items from AI mock interviews. Added alongside the milestones; never changes their progress.
    mockPractice: [{ _id: false, sessionId: Schema.Types.ObjectId, at: Date, overall: Number, weakTopics: [String], nextDifficulty: String, items: [{ _id: false, kind: String, text: String }] }],
    generatedAt: Date,
  },
  { timestamps: true },
);
schema.index({ tenantId: 1, userId: 1 }, { unique: true });
schema.plugin(tenantPlugin);
export const Roadmap = model("Roadmap", schema);
