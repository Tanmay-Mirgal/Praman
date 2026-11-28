import { Router } from "express";
import { z } from "zod";
import { Types } from "mongoose";
import {
  AT_RISK_THRESHOLD,
  fitModel,
  predict,
  topRiskFactors,
  type Features,
  type MockReport,
  type Sample,
} from "@praman/shared";
import { ApprovalItem, MockAttempt, StudentSkill, TargetRole, User } from "../../db/models";
import { requireAuth } from "../../middleware/auth";
import { requireRole } from "../../middleware/rbac";
import { AppError, notFound, parseObjectId } from "../../util/errors";
import { append } from "../audit/audit";
import { CURRENT_STUDENTS, verifiedSkillIdsByUser } from "../decisions/service";
import { topicTask } from "../gap/tasks";

/**
 * Predictive at-risk analytics. The model only SUGGESTS. A student is at-risk for the system
 * only after an officer confirms an at_risk_review approval. Students never see a probability.
 */
export const predictRouter = Router();
predictRouter.use(requireAuth);

async function trainModel() {
  const alumni = await User.find({ role: "student", isPreviousBatch: true, "pastOutcome.placed": { $exists: true } }).lean();
  const samples: Sample[] = alumni.map((a) => ({
    x: {
      coverage: a.pastFeatures?.coverage ?? 0,
      cgpa: a.cgpa ?? 6,
      backlogs: a.backlogs ?? 0,
      mock: a.pastFeatures?.mock ?? null,
      confidence: a.pastFeatures?.confidence ?? null,
    },
    y: a.pastOutcome?.placed ? 1 : 0,
  }));
  return { model: fitModel(samples), samples: samples.length };
}

async function currentFeatures() {
  const [students, roles, verified, skills, attempts] = await Promise.all([
    User.find(CURRENT_STUDENTS).lean(),
    TargetRole.find().lean(),
    verifiedSkillIdsByUser(),
    StudentSkill.find({ confidence: { $exists: true, $ne: null } }).select("userId confidence").lean(),
    MockAttempt.find({ status: "completed" }).sort({ completedAt: 1 }).select("userId report").lean(),
  ]);
  const required = new Map(roles.map((r) => [String(r._id), r.requiredSkillIds.map(String)]));
  const conf = new Map<string, number[]>();
  for (const s of skills) conf.set(String(s.userId), [...(conf.get(String(s.userId)) ?? []), s.confidence as number]);
  const mock = new Map<string, number>();
  for (const a of attempts) mock.set(String(a.userId), (a.report as MockReport).percent);

  return students.map((s) => {
    const req = s.targetRoleId ? (required.get(String(s.targetRoleId)) ?? []) : [];
    const have = new Set(verified.get(String(s._id)) ?? []);
    const cs = conf.get(String(s._id));
    const features: Features = {
      coverage: req.length ? req.filter((r) => have.has(r)).length / req.length : 0,
      cgpa: s.cgpa ?? 6,
      backlogs: s.backlogs ?? 0,
      mock: mock.get(String(s._id)) ?? null,
      confidence: cs?.length ? cs.reduce((a, b) => a + b, 0) / cs.length : null,
    };
    return { student: s, features, hasTarget: Boolean(s.targetRoleId) };
  });
}

predictRouter.get("/predict/batch", requireRole("officer"), async (_req, res) => {
  const { model, samples } = await trainModel();
  const rows = await currentFeatures();
  const reviews = await ApprovalItem.find({ kind: "at_risk_review" }).sort({ createdAt: 1 }).lean();
  const reviewBy = new Map<string, (typeof reviews)[number]>();
  for (const r of reviews) reviewBy.set(String(r.refId), r); // latest wins

  const scored = rows
    .map((r) => {
      const p = predict(model, r.features);
      const review = reviewBy.get(String(r.student._id));
      const status = r.student.atRiskConfirmedAt
        ? "confirmed"
        : review?.status === "pending"
          ? "pending"
          : review?.status === "rejected"
            ? "dismissed"
            : "none";
      return {
        id: String(r.student._id),
        name: r.student.name,
        branch: r.student.branch,
        probability: Math.round(p.probability * 1000) / 1000,
        atRisk: p.probability < AT_RISK_THRESHOLD,
        factors: topRiskFactors(p.contributions).map((c) => ({ feature: c.feature, label: c.label, effect: Math.round(c.effect * 100) / 100 })),
        features: r.features,
        status,
        needsTargetRole: !r.hasTarget,
      };
    })
    .sort((a, b) => a.probability - b.probability);

  const mean = scored.length ? scored.reduce((s, r) => s + r.probability, 0) / scored.length : null;
  res.json({
    model: { trainedOn: samples, accuracy: Math.round(model.accuracy * 100) / 100, threshold: AT_RISK_THRESHOLD, features: ["Verified coverage of target role", "CGPA", "Backlogs", "Latest mock score", "Evidence confidence"], excluded: ["gender", "category"] },
    batch: { students: scored.length, likelyPlacementRate: mean === null ? null : Math.round(mean * 1000) / 1000, atRisk: scored.filter((s) => s.atRisk).length },
    students: scored.slice(0, 200),
  });
});

const flagSchema = z.object({ userIds: z.array(z.string()).min(1).max(100) });

predictRouter.post("/predict/flag", requireRole("officer"), async (req, res) => {
  const { userIds } = flagSchema.parse(req.body);
  const { model } = await trainModel();
  const rows = await currentFeatures();
  const byId = new Map(rows.map((r) => [String(r.student._id), r]));
  const created = [];
  for (const raw of userIds) {
    const id = parseObjectId(raw, "Student").toString();
    const row = byId.get(id);
    if (!row) throw notFound("Student");
    const pending = await ApprovalItem.findOne({ kind: "at_risk_review", refId: row.student._id, status: "pending" });
    if (pending || row.student.atRiskConfirmedAt) continue;
    const p = predict(model, row.features);
    const item = await ApprovalItem.create({
      kind: "at_risk_review",
      refId: row.student._id,
      payload: {
        studentName: row.student.name,
        probability: Math.round(p.probability * 100) / 100,
        factors: topRiskFactors(p.contributions).map((c) => c.label),
        suggestedBy: "model",
      },
    });
    await append(req.user!.id, "at_risk.suggested", { userId: id, approvalId: String(item._id) });
    created.push(item._id);
  }
  res.status(201).json({ created: created.length });
});

// Student: a support plan appears only AFTER an officer confirmed. No score or label is exposed.
predictRouter.get("/me/support-plan", requireRole("student"), async (req, res) => {
  const me = await User.findById(req.user!.id).lean();
  if (!me?.atRiskConfirmedAt) return res.json({ plan: null });
  const mentor = me.mentorId ? await User.findById(me.mentorId).select("name").lean() : null;
  const latest = await MockAttempt.findOne({ userId: me._id, status: "completed" }).sort({ completedAt: -1 }).lean();
  const weak = (latest?.report as MockReport | undefined)?.weakTopics ?? [];
  res.json({
    plan: {
      mentor: mentor?.name ?? null,
      since: me.atRiskConfirmedAt,
      steps: [
        mentor ? `Meet ${mentor.name}, your assigned mentor, this week.` : "Your placement officer will assign you a mentor.",
        "Pick a target role and get one more skill verified with evidence.",
        ...weak.slice(0, 2).map((t) => topicTask(t)),
      ],
    },
  });
});

// Mentor: students assigned for support
predictRouter.get("/mentor/support-students", requireRole("mentor"), async (req, res) => {
  const students = await User.find({ mentorId: new Types.ObjectId(req.user!.id), atRiskConfirmedAt: { $exists: true } })
    .select("name branch cgpa backlogs atRiskConfirmedAt")
    .lean();
  if (!students) throw new AppError(404, "not_found", "No students");
  res.json({ students });
});
