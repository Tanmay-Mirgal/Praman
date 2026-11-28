import { Schema, model } from "mongoose";

const schema = new Schema(
  {
    key: { type: String, required: true, unique: true },
    response: { type: Schema.Types.Mixed, required: true },
  },
  { timestamps: true, minimize: false },
);
export const LlmCache = model("LlmCache", schema);
