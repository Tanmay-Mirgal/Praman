import { Router } from "express";
import { z } from "zod";
import { Types } from "mongoose";
import { MockAttempt, Skill, StudentSkill, TargetRole, User } from "../../db/models";
import { append } from "../audit/audit";
import { requireAuth } from "../../middleware/auth";
import { requireRole } from "../../middleware/rbac";
import { notFound, parseObjectId } from "../../util/errors";
import { learningTask, topicTask } from "./tasks";

export const gapRouter = Router();
gapRouter.use(requireAuth);

gapRouter.get("/roles", async (_req, res) => {
  res.json({ roles: await TargetRole.find().sort({ title: 1 }).lean() });
});

// Gap = required skills minus the student's VERIFIED skills.
gapRouter.post("/me/target-role", requireRole("student"), async (req, res) => {
  const { roleId } = z.object({ roleId: z.string() }).parse(req.body);
  const role = await TargetRole.findById(parseObjectId(roleId, "Role"));
  if (!role) throw notFound("Role");
  await User.updateOne({ _id: new Types.ObjectId(req.user!.id) }, { $set: { targetRoleId: role._id } });
  await append(req.user!.id, "profile.target_role_set", { roleId: String(role._id) });
  res.json({ targetRoleId: role._id });
});

gapRouter.get("/me/gap", requireRole("student"), async (req, res) => {
  const roleId = z.string().parse(req.query.roleId);
  const role = await TargetRole.findById(parseObjectId(roleId, "Role")).lean();
  if (!role) throw notFound("Role");
  const mine = await StudentSkill.find({ userId: new Types.ObjectId(req.user!.id) }).lean();
  const stateBySkill = new Map(mine.map((m) => [String(m.skillId), m.state]));
  const skills = await Skill.find({ _id: { $in: role.requiredSkillIds } }).lean();

  const required = skills.map((s) => ({
    skillId: s._id,
    label: s.label,
    state: stateBySkill.get(String(s._id)) ?? null,
    verified: stateBySkill.get(String(s._id)) === "verified",
  }));
  const missing = required.filter((r) => !r.verified).map((r) => ({ ...r, task: learningTask(r.label, r.state) }));
  res.json({ role: { id: role._id, title: role.title }, required, missing });
});

// Learning path v2: skill gap for the target role + weak topics from the latest completed mock drive.
gapRouter.get("/me/learning-path", requireRole("student"), async (req, res) => {
  const uid = new Types.ObjectId(req.user!.id);
  const me = await User.findById(uid).lean();
  const mine = await StudentSkill.find({ userId: uid }).lean();
  const stateBySkill = new Map(mine.map((m) => [String(m.skillId), m.state]));

  const role = me?.targetRoleId ? await TargetRole.findById(me.targetRoleId).lean() : null;
  const skills = role ? await Skill.find({ _id: { $in: role.requiredSkillIds } }).lean() : [];
  const skillTasks = skills
    .filter((s) => stateBySkill.get(String(s._id)) !== "verified")
    .map((s) => ({ kind: "skill" as const, title: s.label, task: learningTask(s.label, stateBySkill.get(String(s._id)) ?? null) }));

  const latest = await MockAttempt.findOne({ userId: uid, status: "completed" }).sort({ completedAt: -1 }).lean();
  const report = latest?.report as { percent: number; weakTopics: string[] } | undefined;
  const topicTasks = (report?.weakTopics ?? []).map((t) => ({ kind: "mock" as const, title: t, task: topicTask(t) }));

  res.json({
    role: role ? { id: role._id, title: role.title } : null,
    latestMock: report ? { attemptId: latest!._id, percent: report.percent, weakTopics: report.weakTopics } : null,
    tasks: [...skillTasks, ...topicTasks, { kind: "retake" as const, title: "Retake the mock drive", task: "After finishing the tasks above, retake the mock drive. You get a fresh set of questions and can compare scores." }],
  });
});
