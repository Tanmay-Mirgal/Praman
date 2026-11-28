import { Router } from "express";
import { paginationSchema } from "@praman/shared";
import { requireAuth } from "../../middleware/auth";
import { requireRole } from "../../middleware/rbac";
import { AuditLog } from "../../db/models";
import { AppError } from "../../util/errors";
import { config } from "../../config";
import { tamperOldEntry, verifyChain } from "./audit";

export const auditRouter = Router();
auditRouter.use(requireAuth, requireRole("officer"));

auditRouter.get("/", async (req, res) => {
  const { page, limit } = paginationSchema.parse(req.query);
  const prefix = typeof req.query.prefix === "string" ? req.query.prefix.replace(/[^a-z._-]/gi, "") : "";
  const filter = prefix ? { action: { $regex: `^${prefix.replace(/\./g, "\\.")}` } } : {};
  const [items, total] = await Promise.all([
    AuditLog.find(filter)
      .sort({ seq: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    AuditLog.countDocuments(filter),
  ]);
  res.json({ items, total, page, limit });
});

auditRouter.get("/verify", async (_req, res) => {
  res.json(await verifyChain());
});

auditRouter.post("/demo-tamper", async (_req, res) => {
  if (config.isProd) throw new AppError(404, "not_found", "Route not found");
  const result = await tamperOldEntry();
  res.json({ tampered: result });
});
