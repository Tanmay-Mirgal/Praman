import { Router } from "express";
import { z } from "zod";
import { Types } from "mongoose";
import { Attestation, Evidence, Skill, StudentSkill, User } from "../../db/models";
import { requireAuth } from "../../middleware/auth";
import { requireRole } from "../../middleware/rbac";
import { append } from "../audit/audit";
import { notFound, parseObjectId } from "../../util/errors";

export const skillsRouter = Router();
skillsRouter.use(requireAuth);

skillsRouter.get("/skills/catalog", async (_req, res) => {
  res.json({ skills: await Skill.find().sort({ category: 1, label: 1 }).lean() });
});

skillsRouter.get("/me/skills", requireRole("student"), async (req, res) => {
  const userId = new Types.ObjectId(req.user!.id);
  const [skills, catalog, evidence] = await Promise.all([
    StudentSkill.find({ userId }).lean(),
    Skill.find().lean(),
    Evidence.find({ userId }).lean(),
  ]);
  const label = new Map(catalog.map((s) => [String(s._id), s]));
  res.json({
    skills: skills.map((ss) => ({
      id: ss._id,
      skillId: ss.skillId,
      label: label.get(String(ss.skillId))?.label ?? "Unknown",
      category: label.get(String(ss.skillId))?.category,
      state: ss.state,
      source: ss.source,
      verifiedAt: ss.verifiedAt,
      expiresAt: ss.expiresAt,
      confidence: ss.confidence ?? null,
      confidenceFactors: ss.confidenceFactors ?? null,
      coherenceFlags: ss.coherenceFlags ?? [],
      evidence: evidence
        .filter((e) => String(e.studentSkillId) === String(ss._id))
        .map((e) => ({
          id: e._id,
          repoUrl: e.repoUrl,
          filePath: e.filePath,
          commitSha: e.commitSha,
          commitUrl: `${e.repoUrl}/commit/${e.commitSha}`,
          fileUrl: `${e.repoUrl}/blob/${e.commitSha}/${e.filePath}`,
        })),
    })),
  });
});

const claimSchema = z.object({ skillId: z.string() });

skillsRouter.post("/me/skills", requireRole("student"), async (req, res) => {
  const { skillId } = claimSchema.parse(req.body);
  const sid = parseObjectId(skillId, "Skill");
  if (!(await Skill.findById(sid))) throw notFound("Skill");
  const userId = new Types.ObjectId(req.user!.id);
  const existing = await StudentSkill.findOne({ userId, skillId: sid });
  if (existing) return void res.json({ skill: existing });
  const ss = await StudentSkill.create({ userId, skillId: sid, state: "claimed", source: "manual" });
  await append(req.user!.id, "skill.claimed", { studentSkillId: String(ss._id), skillId });
  res.status(201).json({ skill: ss });
});

// Plain-words explanation of why a skill is in its current state.
skillsRouter.get("/skills/:id/explain", async (req, res) => {
  const id = parseObjectId(req.params.id, "Skill");
  const ss = await StudentSkill.findById(id).lean();
  if (!ss) throw notFound("Skill");
  const isOwner = String(ss.userId) === req.user!.id;
  if (!isOwner && !["officer", "mentor"].includes(req.user!.role)) throw notFound("Skill");

  const [skill, evidence, attestations, owner] = await Promise.all([
    Skill.findById(ss.skillId).lean(),
    Evidence.find({ studentSkillId: ss._id }).lean(),
    Attestation.find({ studentSkillId: ss._id }).lean(),
    User.findById(ss.userId).lean(),
  ]);
  const label = skill?.label ?? "this skill";
  const ev = evidence.map((e) => ({
    repoUrl: e.repoUrl,
    filePath: e.filePath,
    commitSha: e.commitSha,
    commitUrl: `${e.repoUrl}/commit/${e.commitSha}`,
  }));

  let explanation: string;
  switch (ss.state) {
    case "claimed":
      explanation = `${label} is only claimed: it was added by ${owner?.name ?? "the student"} with no proof attached. It does not count toward eligibility.`;
      break;
    case "observed":
      explanation = `${label} is observed: GitHub reports this language in repos ${owner?.name ?? "the student"} contributed to, but no file with commits authored by them proves it yet. Observed skills do not count toward eligibility.`;
      break;
    case "evidence_linked":
      explanation = `${label} is linked to ${ev.length} file(s) in public GitHub repos with commits authored by the student. It becomes verified after the student passes the "Defend your repo" viva and an officer or mentor approves it.`;
      break;
    case "verified":
      explanation = `${label} is verified${ss.verifiedAt ? ` since ${ss.verifiedAt.toISOString().slice(0, 10)}` : ""} (${ss.source === "attestation" ? "mentor attestation approved by a reviewer" : "viva passed and approved by a reviewer"}). It expires ${ss.expiresAt ? ss.expiresAt.toISOString().slice(0, 10) : "after 12 months"}.`;
      break;
    default:
      explanation = `${label} was verified earlier but the 12-month validity ended. Re-run the viva to verify it again.`;
  }
  if (attestations.length) explanation += ` A mentor attestation is on file (${attestations.length}).`;
  res.json({ studentSkillId: ss._id, state: ss.state, explanation, evidence: ev, attestations: attestations.length });
});

