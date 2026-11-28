import { Schema, model } from "mongoose";
import { tenantPlugin } from "../tenantPlugin";

const companySchema = new Schema(
  {
    name: { type: String, required: true },
    contactName: String,
    contactEmail: { type: String, required: true },
    sector: String,
  },
  { timestamps: true },
);
companySchema.plugin(tenantPlugin);
export const Company = model("Company", companySchema);

const campaignSchema = new Schema(
  {
    subject: { type: String, required: true },
    body: { type: String, required: true },
    companyIds: [Schema.Types.ObjectId],
    createdBy: String,
    simulated: { type: Boolean, default: true },
  },
  { timestamps: true },
);
campaignSchema.plugin(tenantPlugin);
export const Campaign = model("Campaign", campaignSchema);

const outboxSchema = new Schema(
  {
    campaignId: { type: Schema.Types.ObjectId, ref: "Campaign", required: true, index: true },
    companyId: { type: Schema.Types.ObjectId, ref: "Company", required: true },
    companyName: String,
    to: String,
    subject: String,
    body: String,
    status: { type: String, enum: ["sent_simulated", "replied"], default: "sent_simulated" },
    replyText: String,
    repliedAt: Date,
    slots: [{ _id: false, date: String, note: String, clash: String, approvalId: Schema.Types.ObjectId }],
  },
  { timestamps: true },
);
outboxSchema.plugin(tenantPlugin);
export const OutboxMessage = model("OutboxMessage", outboxSchema);
