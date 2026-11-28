import { Router } from "express";
import { z } from "zod";
import { Types } from "mongoose";
import { Appeal, Decision } from "../../db/models";
import { requireAuth } from "../../middleware/auth";
import { requireRole } from "../../middleware/rbac";
import { AppError, notFound, parseObjectId } from "../../util/errors";
import { append } from "../audit/audit";

export const appealsRouter = Router();
appealsRouter.use(requireAuth);

const createSchema = z.object({ decisionId: z.string(), reason: z.string().min(5).max(2000) });

appealsRouter.post("/", requireRole("student"), async (req, res) => {
  const { decisionId, reason } = createSchema.parse(req.body);
  const decision = await Decision.findOne({ _id: parseObjectId(decisionId, "Decision"), userId: new Types.ObjectId(req.user!.id) });
  if (!decision) throw notFound("Decision");
  if (decision.eligible) throw new AppError(400, "not_appealable", "Only 'not eligible' decisions can be appealed");
  if (await Appeal.findOne({ decisionId: decision._id, status: "open" })) {
    throw new AppError(409, "appeal_open", "An appeal is already open for this decision");
  }
  const appeal = await Appeal.create({ decisionId: decision._id, userId: decision.userId, reason });
  await append(req.user!.id, "appeal.created", { appealId: String(appeal._id), decisionId: String(decision._id) });
  res.status(201).json({ appeal });
});

appealsRouter.get("/", requireRole("officer"), async (req, res) => {
  const status = z.enum(["open", "upheld", "rejected"]).optional().parse(req.query.status);
  const appeals = await Appeal.find(status ? { status } : {}).sort({ createdAt: -1 }).limit(200).lean();
  const decisions = await Decision.find({ _id: { $in: appeals.map((a) => a.decisionId) } }).lean();
  const byId = new Map(decisions.map((d) => [String(d._id), d]));
  const { User, Drive } = await import("../../db/models");
  const users = await User.find({ _id: { $in: appeals.map((a) => a.userId) } }).select("name").lean();
  const drives = await Drive.find({ _id: { $in: decisions.map((d) => d.driveId) } }).lean();
  res.json({
    appeals: appeals.map((a) => {
      const d = byId.get(String(a.decisionId));
      return {
        ...a,
        studentName: users.find((u) => String(u._id) === String(a.userId))?.name,
        drive: drives.find((x) => String(x._id) === String(d?.driveId)),
        decision: d && { id: d._id, ruleVersion: d.ruleVersion, reasons: d.reasons, eligible: d.eligible },
      };
    }),
  });
});

const decideSchema = z.object({ uphold: z.boolean(), note: z.string().min(1).max(1000) });

appealsRouter.post("/:id/decide", requireRole("officer"), async (req, res) => {
  const { uphold, note } = decideSchema.parse(req.body);
  const appeal = await Appeal.findById(parseObjectId(req.params.id, "Appeal"));
  if (!appeal) throw notFound("Appeal");
  if (appeal.status !== "open") throw new AppError(409, "already_decided", "This appeal was already decided");
  const original = await Decision.findById(appeal.decisionId);
  if (!original) throw notFound("Decision");

  appeal.status = uphold ? "upheld" : "rejected";
  appeal.officerNote = note;
  await appeal.save();

  let overrideId: string | undefined;
  if (uphold) {
    // New decision; the original stays untouched.
    const override = await Decision.create({
      userId: original.userId,
      driveId: original.driveId,
      ruleSetId: original.ruleSetId,
      ruleVersion: original.ruleVersion,
      inputSnapshot: original.inputSnapshot,
      inputHash: original.inputHash,
      eligible: true,
      reasons: [
        ...original.reasons.map((r) => ({ ruleId: r.ruleId, message: r.message, passed: r.passed })),
        { ruleId: "appeal", message: `Appeal upheld by officer: ${note}`, passed: true },
      ],
      overrideReason: "appeal_upheld",
      supersedesId: original._id,
    });
    overrideId = String(override._id);
  }
  await append(req.user!.id, uphold ? "appeal.upheld" : "appeal.rejected", {
    appealId: String(appeal._id),
    decisionId: String(original._id),
    overrideDecisionId: overrideId ?? null,
  });
  res.json({ appeal, overrideDecisionId: overrideId ?? null });
});
