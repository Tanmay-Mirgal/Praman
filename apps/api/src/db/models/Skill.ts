import { Schema, model } from "mongoose";
import { SKILL_CATEGORIES } from "@praman/shared";

const schema = new Schema(
  {
    label: { type: String, required: true, unique: true },
    aliases: { type: [String], default: [] },
    escoUri: { type: String, default: null }, // never invent URIs
    category: { type: String, enum: SKILL_CATEGORIES, required: true },
  },
  { timestamps: true },
);
export const Skill = model("Skill", schema);
