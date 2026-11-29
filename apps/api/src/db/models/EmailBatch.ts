import { Schema, model } from "mongoose";
import { tenantPlugin } from "../tenantPlugin";

// One officer confirmation that queued emails for a drive. The jobs live in EmailJob.
const schema = new Schema(
  {
    driveId: { type: Schema.Types.ObjectId, ref: "Drive", required: true, index: true },
    createdBy: { type: String, required: true },
    templateType: { type: String, required: true },
    subject: { type: String, required: true },
    note: { type: String, default: "" },
    recipients: { type: Number, default: 0 },
  },
  { timestamps: true },
);
schema.plugin(tenantPlugin);
export const EmailBatch = model("EmailBatch", schema);
