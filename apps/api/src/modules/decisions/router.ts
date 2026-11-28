import { Router } from "express";
import { Decision, RuleSet } from "../../db/models";
import { requireAuth } from "../../middleware/auth";
import { notFound, parseObjectId } from "../../util/errors";
import { hashObject, replay, type InputSnapshot } from "@praman/shared";
import { parseDefinition } from "./service";

export const decisionsRouter = Router();
decisionsRouter.use(requireAuth);

async function loadVisible(id: unknown, user: { id: string; role: string }) {
  const d = await Decision.findById(parseObjectId(id, "Decision"));
  if (!d) throw notFound("Decision");
  if (user.role === "student" && String(d.userId) !== user.id) throw notFound("Decision");
  if (!["student", "officer"].includes(user.role)) throw notFound("Decision");
  return d;
}

decisionsRouter.get("/:id", async (req, res) => {
  res.json({ decision: await loadVisible(req.params.id, req.user!) });
});

// Re-evaluates the stored snapshot with the stored rule version; must match exactly.
decisionsRouter.get("/:id/replay", async (req, res) => {
  const d = await loadVisible(req.params.id, req.user!);
  const ruleSet = await RuleSet.findById(d.ruleSetId);
  if (!ruleSet) throw notFound("Rule set");
  const snapshot = d.inputSnapshot as InputSnapshot;
  const result = replay(snapshot, parseDefinition(ruleSet.definition));

  // An appeal override intentionally differs from the rules; compare with the decision it replaced.
  const baseline = d.supersedesId ? await Decision.findById(d.supersedesId) : d;
  const expected = baseline ? { eligible: baseline.eligible, reasons: baseline.reasons.map((r) => ({ ruleId: r.ruleId, message: r.message, passed: r.passed })) } : null;
  const identical = expected !== null && hashObject(expected) === hashObject(result);
  res.json({
    decisionId: d._id,
    ruleVersion: ruleSet.version,
    inputHash: d.inputHash,
    inputHashValid: hashObject(snapshot) === d.inputHash,
    overrideReason: d.overrideReason ?? null,
    replay: result,
    identical,
  });
});
