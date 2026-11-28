import { Router } from "express";
import { z } from "zod";
import { Types } from "mongoose";
import { Application, Drive, InterviewSlot, Profile, ResumeFile, Roadmap, User } from "../../db/models";
import { requireAuth } from "../../middleware/auth";
import { requireRole } from "../../middleware/rbac";
import { AppError, notFound, parseObjectId } from "../../util/errors";
import { append } from "../audit/audit";
import { buildProfileView } from "../profile/router";
import { publishedDemand } from "../roadmap/router";
import { sameSkill } from "@praman/shared";
import { assessmentsFor, skillViews } from "../profile/service";

export const officerRouter = Router();
officerRouter.use(requireAuth, requireRole("officer"));

const students = () => User.find({ role: "student", erasedAt: { $exists: false }, isPreviousBatch: { $ne: true } });

officerRouter.get("/dashboard", async (_req, res) => {
  const now = new Date();
  const [drives, apps, roadmaps, studentRows, demand, slots] = await Promise.all([
    Drive.find({ status: "published" }).lean(),
    Application.find().lean(),
    Roadmap.find({ status: "ready" }).lean(),
    students().lean(),
    publishedDemand(),
    InterviewSlot.find({ status: "confirmed" }).lean(),
  ]);
  const deadline = (d: { deadline?: Date | null; date?: Date | null }) => d.deadline ?? d.date ?? null;
  const active = drives.filter((d) => {
    const dl = deadline(d);
    return !dl || dl >= now;
  });
    const name = (id: unknown) => drives.find((d) => String(d._id) === String(id));

  const awaiting = apps.filter((a) => a.stage === "applied").length;
  const needConfirm = apps.filter((a) => a.stage === "applied" && a.verdictAtApply === "needs_confirmation");
  const shortlisted = apps.filter((a) => a.stage === "shortlisted");
  const byDrive = new Map<string, number>();
  for (const a of apps.filter((x) => x.stage === "applied")) byDrive.set(String(a.driveId), (byDrive.get(String(a.driveId)) ?? 0) + 1);

  const studentIds = new Set(studentRows.map((s) => String(s._id)));
  const own = roadmaps.filter((r) => studentIds.has(String(r.userId)));
  const percents = own.map((r) => (r.milestones.length ? (r.milestones.filter((m) => m.done).length / r.milestones.length) * 100 : 0));
  const upcomingInterviews = slots.filter((s) => s.end > now).length;

  res.json({
    activeDrives: {
      count: active.length,
      source: `${drives.length} published drive(s) at your college; ${active.length} have a deadline that has not passed`,
      items: active.map((d) => ({ id: d._id, company: d.company, roleTitle: d.roleTitle, deadline: deadline(d) })),
    },
    needsAttention: {
      awaitingShortlist: awaiting,
      needsConfirmation: needConfirm.length,
      source: "Applications still in the Applied stage, from the applications collection",
      perDrive: [...byDrive.entries()].map(([id, n]) => ({ driveId: id, company: name(id)?.company ?? "Drive", applications: n })),
    },
    interviewsToSchedule: {
      count: shortlisted.length,
      scheduled: upcomingInterviews,
      source: "Shortlisted applications that do not have a confirmed interview slot yet",
    },
    cohortProgress: {
      students: studentRows.length,
      withRoadmap: own.length,
      averagePercent: percents.length ? Math.round(percents.reduce((a, b) => a + b, 0) / percents.length) : null,
      completedAny: own.filter((r) => r.milestones.some((m) => m.done)).length,
      source: `${own.length} of ${studentRows.length} students at your college have a saved roadmap; progress is completed milestones divided by total milestones`,
    },
    skillDemand: {
      sampleSize: demand.total,
      source: `Counted over ${demand.total} published drive(s) at your college (required and preferred skills)`,
      skills: demand.skills.slice(0, 10),
    },
  });
});

/**
 * Batch readiness: for each skill employers ask for, how many students can prove it. "Unproven" means the student
 * has no such skill or only self-declares it. The training groups list the students to put in one workshop.
 */
officerRouter.get("/readiness", async (_req, res) => {
  const [demand, studentRows] = await Promise.all([publishedDemand(), students().lean()]);
  const profiles = await Profile.find({ userId: { $in: studentRows.map((s) => s._id) } });
  const byUser = new Map(profiles.map((p) => [String(p.userId), p]));
  const wanted = demand.skills.slice(0, 12);
  const rows = wanted.map((d) => ({ skill: d.skill, drives: d.drives, verified: 0, evidence: 0, self: 0, missing: 0, unproven: [] as Array<{ id: string; name: string; state: "missing" | "self_declared" }> }));
  for (const s of studentRows) {
    const profile = byUser.get(String(s._id));
    const views = profile ? skillViews(profile, await assessmentsFor(s._id)) : [];
    for (const r of rows) {
      const v = views.find((x) => sameSkill(x.name, r.skill));
      if (v?.status === "verified") r.verified++;
      else if (v?.status === "evidence_linked") r.evidence++;
      else {
        if (v) r.self++;
        else r.missing++;
        r.unproven.push({ id: String(s._id), name: s.name, state: v ? "self_declared" : "missing" });
      }
    }
  }
  res.json({
    students: studentRows.length,
    drives: demand.total,
    skills: rows.map(({ unproven, ...r }) => ({ ...r, unprovenCount: unproven.length })),
    training: rows
      .filter((r) => r.unproven.length >= 2)
      .sort((a, b) => b.unproven.length - a.unproven.length)
      .slice(0, 6)
      .map((r) => ({ skill: r.skill, drives: r.drives, students: r.unproven })),
  });
});

officerRouter.get("/students", async (_req, res) => {
  const rows = await students().sort({ name: 1 }).lean();
  const ids = rows.map((r) => r._id);
  const [profiles, roadmaps] = await Promise.all([Profile.find({ userId: { $in: ids } }).lean(), Roadmap.find({ userId: { $in: ids } }).lean()]);
  const p = new Map(profiles.map((x) => [String(x.userId), x]));
  const r = new Map(roadmaps.map((x) => [String(x.userId), x]));
  res.json({
    students: rows.map((u) => {
      const road = r.get(String(u._id));
      const done = road?.milestones.filter((m) => m.done).length ?? 0;
      return {
        id: u._id,
        name: u.name,
        branch: u.branch ?? null,
        gradYear: u.gradYear ?? null,
        targetRole: u.targetRole ?? null,
        onboardingDone: Boolean(u.onboardingDone),
        skills: p.get(String(u._id))?.skills.length ?? 0,
        projects: p.get(String(u._id))?.projects.length ?? 0,
        roadmap: road?.status === "ready" ? { done, total: road.milestones.length } : null,
        academics: { entered: { cgpa: u.selfCgpa ?? null, backlogs: u.selfBacklogs ?? null }, confirmed: u.academicConfirmedAt ? { cgpa: u.cgpa ?? null, backlogs: u.backlogs ?? null } : null },
        isSynthetic: Boolean(u.isSynthetic),
      };
    }),
  });
});

async function studentOr404(id: string) {
  const u = await User.findOne({ _id: parseObjectId(id, "Student"), role: "student" });
  if (!u) throw notFound("Student");
  return u;
}

officerRouter.get("/students/:id", async (req, res) => {
  const u = await studentOr404(req.params.id);
  const [view, roadmap] = await Promise.all([buildProfileView(String(u._id)), Roadmap.findOne({ userId: u._id }).lean()]);
  res.json({
    ...view,
    roadmap: roadmap?.status === "ready" ? { done: roadmap.milestones.filter((m) => m.done).length, total: roadmap.milestones.length, targetRole: roadmap.targetRole } : null,
  });
});

officerRouter.get("/students/:id/resume", async (req, res) => {
  const u = await studentOr404(req.params.id);
  const f = await ResumeFile.findOne({ userId: u._id });
  if (!f) throw notFound("Resume");
  await append(req.user!.id, "resume.viewed_by_officer", { studentId: String(u._id) });
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `inline; filename="${f.filename}"`);
  res.setHeader("Cache-Control", "private, no-store");
  res.send(f.data);
});

officerRouter.patch("/students/:id/academics", async (req, res) => {
  const body = z.object({ cgpa: z.coerce.number().min(0).max(10), backlogs: z.coerce.number().int().min(0).max(50) }).parse(req.body);
  const u = await studentOr404(req.params.id);
  u.cgpa = body.cgpa;
  u.backlogs = body.backlogs;
  u.academicConfirmedAt = new Date();
  u.academicConfirmedBy = new Types.ObjectId(req.user!.id);
  await u.save();
  await append(req.user!.id, "academics.confirmed", { studentId: String(u._id), cgpa: body.cgpa, backlogs: body.backlogs });
  res.json({ ok: true });
});

// A Placement Officer reviewing the evidence and confirming a skill is one of the two routes to "Verified".
officerRouter.post("/students/:id/skills/confirm", async (req, res) => {
  const { skill, note } = z.object({ skill: z.string().min(1), note: z.string().max(300).optional() }).parse(req.body);
  const u = await studentOr404(req.params.id);
  const profile = await Profile.findOne({ userId: u._id });
  if (!profile || !profile.skills.some((s) => sameSkill(s.name, skill))) throw new AppError(404, "not_found", "The student does not list that skill");
  if (profile.confirmations.some((c) => sameSkill(c.skill ?? "", skill))) return res.json({ ok: true });
  profile.confirmations.push({ skill, by: new Types.ObjectId(req.user!.id), byName: req.user!.name, note, at: new Date() });
  await profile.save();
  await append(req.user!.id, "skill.confirmed", { studentId: String(u._id), skill });
  res.json({ ok: true });
});

officerRouter.delete("/students/:id/skills/confirm", async (req, res) => {
  const { skill } = z.object({ skill: z.string().min(1) }).parse(req.body);
  const u = await studentOr404(req.params.id);
  const profile = await Profile.findOne({ userId: u._id });
  if (!profile) throw notFound("Profile");
  profile.set("confirmations", profile.confirmations.filter((c) => !sameSkill(c.skill ?? "", skill)));
  await profile.save();
  await append(req.user!.id, "skill.confirmation_removed", { studentId: String(u._id), skill });
  res.json({ ok: true });
});
