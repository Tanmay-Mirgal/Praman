import { Schema, model } from "mongoose";
import { tenantPlugin } from "../tenantPlugin";

// Old drives only had company, roleTitle, date and ruleSetId. They stay readable: `status` defaults to
// "published" and `deadline` falls back to `date`.
const schema = new Schema(
  {
    company: { type: String, required: true },
    roleTitle: { type: String, required: true },
    date: Date, // legacy drive date
    ruleSetId: { type: Schema.Types.ObjectId }, // legacy
    jdText: { type: String, default: "" },
    deadline: Date,
    status: { type: String, enum: ["draft", "published"], default: "published" },
    requiredSkills: { type: [String], default: [] },
    preferredSkills: { type: [String], default: [] },
    minCgpa: Number,
    maxBacklogs: Number,
    // Optional extras for matching and filtering. Old drives have neither.
    allowedBranches: { type: [String], default: [] },
    ctcLpa: Number,
    interviewMinutes: { type: Number, default: 30 },
    interviewer: { type: String, default: "" },
    availability: [{ _id: false, start: Date, end: Date }],
    suggestedBy: { type: String, enum: ["ai", "fixture", "officer"], default: "officer" },
    publishedAt: Date,
    publishedBy: { type: Schema.Types.ObjectId, ref: "User" },
    meetingUrl: { type: String, default: "" }, // default join link for this drive's interviews (https only, validated at the API)
    isSynthetic: { type: Boolean, default: false }, // demo seed data, replaced on the next seed
  },
  { timestamps: true },
);
schema.plugin(tenantPlugin);
export const Drive = model("Drive", schema);
