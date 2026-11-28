import { Schema, model } from "mongoose";
import { tenantPlugin } from "../tenantPlugin";

const schema = new Schema(
  {
    seq: { type: Number, required: true },
    actor: { type: String, required: true },
    action: { type: String, required: true },
    payload: { type: Schema.Types.Mixed, default: {} },
    prevHash: { type: String, required: true },
    hash: { type: String, required: true },
  },
  { timestamps: true, minimize: false }, // minimize:false keeps `{}` payloads so hashes re-verify
);
schema.index({ tenantId: 1, seq: 1 }, { unique: true });
schema.plugin(tenantPlugin);
export const AuditLog = model("AuditLog", schema);

const counterSchema = new Schema({ seq: { type: Number, default: 0 } });
counterSchema.index({ tenantId: 1 }, { unique: true });
counterSchema.plugin(tenantPlugin, { index: false }); // unique tenantId index declared above
export const AuditCounter = model("AuditCounter", counterSchema);
