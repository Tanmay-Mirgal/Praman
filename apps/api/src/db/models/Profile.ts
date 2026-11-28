import { Schema, model } from "mongoose";
import { ACHIEVEMENT_KINDS, SKILL_CATEGORIES } from "@praman/shared";
import { tenantPlugin } from "../tenantPlugin";

const repoSchema = new Schema(
  {
    fullName: { type: String, required: true },
    url: { type: String, required: true },
    description: String,
    language: String,
    languages: [String],
    dependencies: [String],
    topics: [String],
    stars: Number,
    pushedAt: Date,
    importedAt: Date,
    // Skills detected from the repo. Suggestions only: they never count as evidence until the student adds them.
    detectedSkills: [String],
  },
  { _id: false },
);

const projectSchema = new Schema({
  title: { type: String, required: true },
  description: { type: String, default: "" },
  contribution: { type: String, default: "" },
  skills: { type: [String], default: [] },
  link: { type: String, default: "" },
  origin: { type: String, enum: ["manual", "github"], default: "manual" },
  repo: { type: repoSchema, default: undefined },
});

const achievementSchema = new Schema({
  kind: { type: String, enum: ACHIEVEMENT_KINDS, default: "other" },
  title: { type: String, required: true },
  organization: { type: String, default: "" },
  date: { type: String, default: "" },
  description: { type: String, default: "" },
  link: { type: String, default: "" },
  skills: { type: [String], default: [] },
});

const schema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    stepsDone: { type: [Number], default: [] },
    skills: [
      {
        _id: false,
        name: { type: String, required: true },
        category: { type: String, enum: SKILL_CATEGORIES, default: "tool" },
        addedAt: { type: Date, default: Date.now },
      },
    ],
    projects: [projectSchema],
    achievements: [achievementSchema],
    // Placement Officer reviewed a skill's evidence and confirmed it.
    confirmations: [{ _id: false, skill: String, by: Schema.Types.ObjectId, byName: String, note: String, at: Date }],
    resume: {
      type: new Schema(
        {
          filename: String,
          size: Number,
          uploadedAt: Date,
          extraction: { type: String, enum: ["ok", "empty", "failed"] },
          text: String,
          // What the student has already accepted/dismissed, so suggestions do not nag.
          suggestions: { type: Schema.Types.Mixed, default: undefined },
        },
        { _id: false, minimize: false },
      ),
      default: undefined,
    },
    legacyImported: { type: Boolean, default: false },
  },
  { timestamps: true },
);
schema.index({ tenantId: 1, userId: 1 }, { unique: true });
schema.plugin(tenantPlugin);
export const Profile = model("Profile", schema);
