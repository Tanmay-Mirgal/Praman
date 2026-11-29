import "express-async-errors";
import { Router } from "express";
import { z } from "zod";
import { Types } from "mongoose";
import { alignDemand, measureGain, recommendInterventions, sameSkill, type GainSnapshot } from "@praman/shared";
import { Application, Intervention, User } from "../../db/models";
import { requireAuth } from "../../middleware/auth";
import { requireRole } from "../../middleware/rbac";
import { AppError, notFound, parseObjectId } from "../../util/errors";
import { append } from "../audit/audit";
import { loadStudentContexts } from "../drives/matching";
import { cohortRows, publishedDemand } from "../cohort/service";

export const interventionsRouter = Router();
interventionsRouter.use("/officer/interventions", requireAuth, requireRole("officer"));

const TOP = 12;
const SHORTLISTED = ["shortlisted", "interview_scheduled"];

/** Participants who have the skill verified right now (an expired proof does not count). */
async function verifiedNow(ids: Types.ObjectId[], skill: string): Promise<string[]> {
  const ctxs = await loadStudentContexts(ids, { createMissing: false });
  return ids.filter((id) => ctxs.get(String(id))?.views.some((v) => sameSkill(v.name, skill) && v.status === "verified")).map(String);
}

/** The participants' applications in a period: how many, and how many reached shortlisted or an interview. */
async function applicationStats(ids: Types.ObjectId[], range: { from?: Date; to?: Date }): Promise<{ applied: number; shortlisted: number }> {
  const created: Record<string, Date> = {};
  if (range.from) created.$gte = range.from;
  if (range.to) created.$lt = range.to;
  const apps = await Application.find({ userId: { $in: ids }, ...(Object.keys(created).length ? { createdAt: created } : {}) }).select("stage").lean();
  return { applied: apps.length, shortlisted: apps.filter((a) => SHORTLISTED.includes(a.stage)).length };
}

type Doc = InstanceType<typeof Intervention>;
const baselineOf = (d: Doc) => ({ at: d.baseline!.at as Date, verifiedIds: (d.baseline!.verifiedIds ?? []) as string[], applied: d.baseline!.applied ?? 0, shortlisted: d.baseline!.shortlisted ?? 0 });

async function view(d: Doc) {
  const ids = d.studentIds as Types.ObjectId[];
  const base = baselineOf(d);
  const now = await verifiedNow(ids, d.skill);
  const after = await applicationStats(ids, { from: (d.completedAt as Date | undefined) ?? base.at });
  const afterSnap: GainSnapshot = { verifiedIds: now, ...after };
  const gain = measureGain({ verifiedIds: base.verifiedIds, applied: base.applied, shortlisted: base.shortlisted }, afterSnap);
  return {
    id: String(d._id),
    skill: d.skill,
    note: d.note ?? "",
    status: d.status,
    plannedFor: d.plannedFor,
    completedAt: d.completedAt ?? null,
    createdAt: (d as unknown as { createdAt: Date }).createdAt,
    participants: ids.length,
    baseline: { verified: base.verifiedIds.length, applied: base.applied, shortlisted: base.shortlisted },
    gain: {
      ...gain,
      verifiedNow: now.length,
      participants: ids.length,
      applicationsBefore: base.applied,
      applicationsAfter: after.applied,
      note: "This shows what changed after the session, not proof that the session caused it.",
    },
  };
}

/** Which skills to train before the season, from the heatmap and recruiter demand. Rule based; no model. */
interventionsRouter.get("/officer/interventions/recommendations", async (req, res) => {
  const named = (typeof req.query.skills === "string" ? req.query.skills : "").split(",").map((s) => s.trim()).filter(Boolean).slice(0, 20);
  const demand = await publishedDemand();
  const wanted = named.length ? named : demand.skills.slice(0, TOP).map((s) => s.skill);
  const rows = await cohortRows(wanted);
  const aligned = alignDemand(
    { total: demand.total, skills: wanted.map((skill) => ({ skill, drives: demand.skills.find((d) => sameSkill(d.skill, skill))?.drives ?? 0 })) },
    wanted.map((skill) => ({ skill, verified: rows.filter((r) => r.skills[skill] === "verified").length, students: rows.length })),
  );
  const suggestions = recommendInterventions(
    aligned.map((a) => ({ skill: a.skill, gap: a.gap ?? 0, upcomingDrives: a.drives, unproven: rows.filter((r) => r.skills[a.skill] !== "verified").map((r) => r.id!) })),
  );
  const users = await User.find({ _id: { $in: [...new Set(suggestions.flatMap((s) => s.students))] } }).select("name branch").lean();
  const by = new Map(users.map((u) => [String(u._id), u]));
  res.json({
    recommendations: suggestions.map((s) => ({ ...s, students: s.students.map((id) => ({ id, name: by.get(id)?.name ?? "Student", branch: by.get(id)?.branch ?? null })) })),
  });
});

const createBody = z.object({
  skill: z.string().trim().min(1).max(60),
  studentIds: z.array(z.string()).min(1).max(200),
  plannedFor: z.string().refine((s) => !Number.isNaN(Date.parse(s)), "A valid date is needed"),
  note: z.string().trim().max(500).optional(),
});

interventionsRouter.post("/officer/interventions", async (req, res) => {
  const body = createBody.parse(req.body);
  const ids = [...new Set(body.studentIds)].map((id) => parseObjectId(id, "Student"));
  const found = await User.countDocuments({ _id: { $in: ids }, role: "student", erasedAt: { $exists: false } }); // tenant-scoped: another college's students never count
  if (found !== ids.length) throw new AppError(400, "invalid_students", "Some students were not found at your college");
  const now = new Date();
  const [verifiedIds, stats] = await Promise.all([verifiedNow(ids, body.skill), applicationStats(ids, { to: now })]);
  const d = await Intervention.create({ skill: body.skill, studentIds: ids, plannedFor: new Date(body.plannedFor), note: body.note ?? "", createdBy: req.user!.id, baseline: { at: now, verifiedIds, ...stats } });
  await append(req.user!.id, "intervention.planned", { interventionId: String(d._id), skill: body.skill, students: ids.length }, `skill:${body.skill.toLowerCase()}`);
  res.status(201).json({ intervention: await view(d) });
});

interventionsRouter.get("/officer/interventions", async (_req, res) => {
  const rows = await Intervention.find().sort({ createdAt: -1 }).limit(50);
  res.json({ interventions: await Promise.all(rows.map(view)) });
});

interventionsRouter.post("/officer/interventions/:id/complete", async (req, res) => {
  const id = parseObjectId(req.params.id, "Intervention");
  const d = await Intervention.findById(id);
  if (!d) throw notFound("Intervention");
  const done = await Intervention.findOneAndUpdate({ _id: id, status: "planned" }, { status: "completed", completedAt: new Date() }, { new: true });
  if (!done) throw new AppError(409, "already_completed", "This session is already marked completed");
  await append(req.user!.id, "intervention.completed", { interventionId: String(id), skill: d.skill }, `skill:${d.skill.toLowerCase()}`);
  res.json({ intervention: await view(done) });
});
