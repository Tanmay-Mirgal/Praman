import { Router } from "express";
import { z } from "zod";
import { ApprovalItem, Evidence, Skill, StudentSkill, User } from "../../db/models";
import { requireAuth } from "../../middleware/auth";
import { requireRole } from "../../middleware/rbac";

export const recruiterRouter = Router();
recruiterRouter.use(requireAuth, requireRole("recruiter", "officer"));

// Verified skills only. Claimed / evidence-linked / expired are never visible here.
recruiterRouter.get("/search", async (req, res) => {
  const q = z.string().min(1).parse(req.query.skill).trim();
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const rx = new RegExp(`^${escaped}$`, "i");
  const skill = await Skill.findOne({ $or: [{ label: rx }, { aliases: rx }] }).lean();
  if (!skill) return void res.json({ skill: null, results: [] });

  const verified = await StudentSkill.find({ skillId: skill._id, state: "verified", expiresAt: { $gt: new Date() } }).lean();
  const [users, evidence, approvals] = await Promise.all([
    User.find({ _id: { $in: verified.map((v) => v.userId) } }).lean(),
    Evidence.find({ studentSkillId: { $in: verified.map((v) => v._id) } }).lean(),
    ApprovalItem.find({ status: "approved", "payload.studentSkillId": { $in: verified.map((v) => String(v._id)) } }).lean(),
  ]);
  const deciderIds = approvals.map((a) => a.decidedBy).filter(Boolean);
  const deciders = await User.find({ _id: { $in: deciderIds } }).select("name").lean();

  const results = verified.map((v) => {
    const user = users.find((u) => String(u._id) === String(v.userId));
    const approval = approvals.find((a) => (a.payload as { studentSkillId?: string }).studentSkillId === String(v._id));
    const approver = deciders.find((d) => String(d._id) === String(approval?.decidedBy))?.name ?? "an officer";
    const when = v.verifiedAt?.toISOString().slice(0, 10) ?? "unknown date";
    const how = v.source === "attestation" ? "mentor attestation" : "viva";
    return {
      studentSkillId: v._id,
      student: { id: user?._id, name: user?.name, branch: user?.branch, isSynthetic: user?.isSynthetic },
      skill: skill.label,
      verifiedAt: v.verifiedAt,
      reason: `Verified on ${when} via ${how} approved by ${approver}`,
      evidence: evidence
        .filter((e) => String(e.studentSkillId) === String(v._id))
        .map((e) => ({
          repoUrl: e.repoUrl,
          filePath: e.filePath,
          commitSha: e.commitSha,
          commitUrl: `${e.repoUrl}/commit/${e.commitSha}`,
        })),
    };
  });
  res.json({ skill: skill.label, results });
});
