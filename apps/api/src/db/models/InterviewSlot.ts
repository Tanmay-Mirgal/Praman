import { Schema, model } from "mongoose";
import { tenantPlugin } from "../tenantPlugin";

const schema = new Schema(
  {
    driveId: { type: Schema.Types.ObjectId, ref: "Drive", required: true, index: true },
    applicationId: { type: Schema.Types.ObjectId, ref: "Application", required: true },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    interviewer: { type: String, default: "" },
    start: { type: Date, required: true },
    end: { type: Date, required: true },
    status: { type: String, enum: ["confirmed", "cancelled"], default: "confirmed" },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);
schema.plugin(tenantPlugin);
export const InterviewSlot = model("InterviewSlot", schema);
