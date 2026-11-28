import { Router } from "express";
import { z } from "zod";
import { Types } from "mongoose";
import { ApprovalItem, Attestation, Drive, Jd, MockAttempt, StudentSkill, User } from "../../db/models";
import { activeRuleSet } from "../decisions/service";
import { findClashes } from "../drives/clash";
import { requireAuth } from "../../middleware/auth";
import { requireRole } from "../../middleware/rbac";
import { AppError, notFound, parseObjectId } from "../../util/errors";
import { append } from "../audit/audit";
import { verifySkill } from "../skills/stateMachine";

export const approvalsRouter = Router();
approvalsRouter.use(requireAuth, requireRole("officer", "mentor"));

const MENTOR_KINDS = ["viva_grade", "low_confidence", "attestation"];

approvalsRouter.get("/", async (req, res) => {
  const status = z.enum(["pending", "approved", "rejected"]).optional().parse(req.query.status);
  const filter: Record<string, unknown> = {};
  if (status) filter.status = status;
  if (req.user!.role === "mentor") filter.kind = { $in: MENTOR_KINDS };
  const items = await ApprovalItem.find(filter).sort({ createdAt: -1 }).limit(200).lean();
  // Attach evidence confidence so a reviewer sees how strong the evidence is (never blocks anything).
  const ids = items.map((i) => (i.payload as { studentSkillId?: string }).studentSkillId).filter((x): x is string => Boolean(x));
  const skills = ids.length ? await StudentSkill.find({ _id: { $in: ids } }).select("confidence coherenceFlags").lean() : [];
  const insight = new Map(skills.map((s) => [String(s._id), { confidence: s.confidence ?? null, flags: (s.coherenceFlags as Array<{ label: string }> | undefined) ?? [] }]));
  res.json({
    items: items.map((i) => {
      const sid = (i.payload as { studentSkillId?: string }).studentSkillId;
      return sid && insight.has(sid) ? { ...i, skillInsight: insight.get(sid) } : i;
    }),
  });
});

const decideSchema = z.object({ approve: z.boolean(), note: z.string().max(1000).optional() });

approvalsRouter.post("/:id/decide", async (req, res) => {
  const { approve, note } = decideSchema.parse(req.body);
  const item = await ApprovalItem.findById(parseObjectId(req.params.id, "Approval"));
  if (!item) throw notFound("Approval");
  if (item.status !== "pending") throw new AppError(409, "already_decided", "This item was already decided");
  if (req.user!.role === "mentor" && !MENTOR_KINDS.includes(item.kind)) throw notFound("Approval");

  const actorId = req.user!.id;
  const payload = item.payload as { studentSkillId?: string };

  // A slot proposed by email becomes a drive only on approval, and only if the day is still free.
  let createdDrive: { _id: Types.ObjectId } | null = null;
  if (item.kind === "drive_slot" && approve) {
    const slot = item.payload as { company: string; date: string; roleTitle?: string };
    const date = new Date(`${slot.date}T00:00:00Z`);
    const { day, clashes, text } = await findClashes(date);
    if (clashes.length) throw new AppError(409, "drive_clash", `Another drive is already on ${day}: ${text}`);
    createdDrive = await Drive.create({ company: slot.company, roleTitle: slot.roleTitle ?? "Campus hiring drive", date, ruleSetId: (await activeRuleSet())._id });
    await append(actorId, "drive.created", { driveId: String(createdDrive._id), company: slot.company, via: "email_slot" });
  }

  if (item.kind === "attestation") {
    const att = await Attestation.findById(item.refId);
    if (att && String(att.mentorId) === actorId) {
      throw new AppError(403, "self_approval", "You cannot approve your own attestation");
    }
  }

  item.status = approve ? "approved" : "rejected";
  item.decidedBy = new Types.ObjectId(actorId);
  item.note = note;
  await item.save();

  if (item.kind === "at_risk_review") {
    if (approve) {
      const mentors = await User.find({ role: "mentor" }).lean();
      const load = await Promise.all(mentors.map(async (m) => ({ m, n: await User.countDocuments({ mentorId: m._id }) })));
      load.sort((a, b) => a.n - b.n);
      const mentorId = (item.payload as { mentorId?: string }).mentorId ?? load[0]?.m._id;
      await User.updateOne({ _id: item.refId }, { $set: { atRiskConfirmedAt: new Date(), ...(mentorId ? { mentorId } : {}) } });
      await append(actorId, "student.at_risk_confirmed", { userId: String(item.refId), mentorId: mentorId ? String(mentorId) : null });
    }
  } else if (item.kind === "interview_questions") {
    await MockAttempt.updateOne({ _id: item.refId }, { $set: { "interview.reviewStatus": approve ? "approved" : "rejected" } });
  } else if (approve) {
    if (item.kind === "jd_skills") {
      await Jd.updateOne({ _id: item.refId }, { $set: { status: "approved" } });
    } else if (payload.studentSkillId) {
      await verifySkill(
        new Types.ObjectId(payload.studentSkillId),
        item._id,
        item.kind === "attestation" ? "attestation" : "viva",
        actorId,
      );
    }
  } else if (item.kind === "jd_skills") {
    await Jd.updateOne({ _id: item.refId }, { $set: { status: "rejected" } });
  } // rejected viva/attestation: skill state is untouched

  await append(actorId, approve ? "approval.approved" : "approval.rejected", {
    approvalId: String(item._id),
    kind: item.kind,
    note: note ?? null,
  });
  res.json({ item, driveId: createdDrive ? String(createdDrive._id) : undefined });
});

// Mentor attestation (non-repo route)
export const attestationsRouter = Router();
attestationsRouter.use(requireAuth, requireRole("mentor"));

const attestSchema = z.object({ userId: z.string(), skillId: z.string(), note: z.string().min(3).max(1000) });

attestationsRouter.post("/", async (req, res) => {
  const { userId, skillId, note } = attestSchema.parse(req.body);
  const { Skill, StudentSkill } = await import("../../db/models");
  const uid = parseObjectId(userId, "Student");
  const sid = parseObjectId(skillId, "Skill");
  const student = await User.findOne({ _id: uid, role: "student" });
  if (!student || !(await Skill.findById(sid))) throw notFound("Student or skill");

  const ss =
    (await StudentSkill.findOne({ userId: uid, skillId: sid })) ??
    (await StudentSkill.create({ userId: uid, skillId: sid, state: "claimed", source: "manual" }));
  if (ss.state === "verified") throw new AppError(409, "already_verified", "Skill is already verified");

  const att = await Attestation.create({ studentSkillId: ss._id, mentorId: new Types.ObjectId(req.user!.id), note });
  const skill = await Skill.findById(sid);
  const item = await ApprovalItem.create({
    kind: "attestation",
    refId: att._id,
    payload: {
      studentSkillId: String(ss._id),
      studentName: student.name,
      skillLabel: skill?.label,
      mentorName: req.user!.name,
      note,
    },
  });
  await append(req.user!.id, "attestation.created", { attestationId: String(att._id), studentSkillId: String(ss._id) });
  res.status(201).json({ attestation: att, approval: item });
});

// Mentor helper: list students to attest for
attestationsRouter.get("/students", async (_req, res) => {
  const students = await User.find({ role: "student", isPreviousBatch: { $ne: true } }).select("name branch").sort({ name: 1 }).limit(500).lean();
  res.json({ students });
});
