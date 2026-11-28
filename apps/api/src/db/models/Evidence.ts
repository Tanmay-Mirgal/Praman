import { Schema, model } from "mongoose";
import { tenantPlugin } from "../tenantPlugin";

const schema = new Schema(
  {
    studentSkillId: { type: Schema.Types.ObjectId, ref: "StudentSkill", required: true, index: true },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    type: { type: String, enum: ["github_file"], default: "github_file" },
    repoUrl: { type: String, required: true },
    filePath: { type: String, required: true },
    commitSha: { type: String, required: true },
    contentHash: { type: String, required: true },
    authoredCommitCount: { type: Number, required: true },
  },
  { timestamps: true },
);
schema.plugin(tenantPlugin);
export const Evidence = model("Evidence", schema);
