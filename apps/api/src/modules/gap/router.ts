import { Router } from "express";
import { z } from "zod";
import { Types } from "mongoose";
import { Skill, StudentSkill, TargetRole } from "../../db/models";
import { requireAuth } from "../../middleware/auth";
import { requireRole } from "../../middleware/rbac";
import { notFound, parseObjectId } from "../../util/errors";
import { learningTask } from "./tasks";

export const gapRouter = Router();
gapRouter.use(requireAuth);

gapRouter.get("/roles", async (_req, res) => {
  res.json({ roles: await TargetRole.find().sort({ title: 1 }).lean() });
});

// Gap = required skills minus the student's VERIFIED skills.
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
