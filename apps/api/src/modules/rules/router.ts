import { Router } from "express";
import { Types } from "mongoose";
import { z } from "zod";
import { ruleSetDefinitionSchema, simulate } from "@praman/shared";
import { Drive, RuleSet } from "../../db/models";
import { requireAuth } from "../../middleware/auth";
import { requireRole } from "../../middleware/rbac";
import { append } from "../audit/audit";
import { activeRuleSet, loadCohort, parseDefinition, reevaluateAllDrives } from "../decisions/service";

export const rulesRouter = Router();
rulesRouter.use(requireAuth, requireRole("officer"));

const bodySchema = z.object({ definition: ruleSetDefinitionSchema });

rulesRouter.get("/active", async (_req, res) => {
  res.json({ ruleSet: await activeRuleSet() });
});

rulesRouter.get("/versions", async (_req, res) => {
  res.json({ versions: await RuleSet.find().sort({ version: -1 }).lean() });
});

// Pure what-if: evaluates the whole tenant cohort, writes nothing (no DB, no audit).
rulesRouter.post("/simulate", async (req, res) => {
  const { definition } = bodySchema.parse(req.body);
  const current = await activeRuleSet();
  const cohort = await loadCohort();
  res.json({
    currentVersion: current.version,
    ...simulate(cohort, parseDefinition(current.definition), definition),
  });
});

rulesRouter.post("/publish", async (req, res) => {
  const { definition } = bodySchema.parse(req.body);
  const actor = req.user!.id;
  const prev = await activeRuleSet();
  const version = prev.version + 1;
  await RuleSet.updateMany({ isActive: true }, { $set: { isActive: false } });
  const created = await RuleSet.create({
    version,
    definition,
    isActive: true,
    publishedBy: new Types.ObjectId(actor),
  });
  await Drive.updateMany({}, { $set: { ruleSetId: created._id } });
  await append(actor, "rule.published", { version, ruleCount: definition.rules.length });
  const decisions = await reevaluateAllDrives(actor);
  res.status(201).json({ ruleSet: created, decisionsWritten: decisions });
});
