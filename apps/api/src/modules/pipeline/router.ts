import { Router } from "express";
import { z } from "zod";
import { Types } from "mongoose";
import { STAGES, canAdvance, type Stage } from "@praman/shared";
import { Application, Drive, User } from "../../db/models";
import { requireAuth } from "../../middleware/auth";
import { requireRole } from "../../middleware/rbac";
import { AppError, notFound, parseObjectId } from "../../util/errors";
import { append } from "../audit/audit";
import { getOrCreateDecision, verifiedSkillIdsByUser } from "../decisions/service";

export const pipelineRouter = Router();
pipelineRouter.use(requireAuth);

const present = (a: InstanceType<typeof Application>) => ({
  id: a._id,
  driveId: a.driveId,
  stage: a.stage,
  stageHistory: a.stageHistory,
  offer: a.offer,
});

// Student: apply to a drive. Only possible when the latest decision says "eligible".
pipelineRouter.post("/me/applications", requireRole("student"), async (req, res) => {
  const { driveId } = z.object({ driveId: z.string() }).parse(req.body);
  const uid = new Types.ObjectId(req.user!.id);
  const [drive, student] = await Promise.all([Drive.findById(parseObjectId(driveId, "Drive")), User.findById(uid)]);
  if (!drive || !student) throw notFound("Drive");
  const verified = (await verifiedSkillIdsByUser([uid])).get(String(uid)) ?? [];
  const decision = await getOrCreateDecision(student, verified, drive, req.user!.id);
  if (!decision.eligible) {
    throw new AppError(403, "not_eligible", "You are not eligible for this drive. Check the failed rule on the Drives page or file an appeal.");
  }
  if (await Application.findOne({ userId: uid, driveId: drive._id })) {
    throw new AppError(409, "already_applied", "You already applied to this drive");
  }
  const app = await Application.create({
    userId: uid,
    driveId: drive._id,
    stage: "applied",
    stageHistory: [{ stage: "applied", at: new Date(), by: req.user!.id }],
  });
  await append(req.user!.id, "application.created", { applicationId: String(app._id), driveId: String(drive._id) });
  res.status(201).json({ application: present(app) });
});

pipelineRouter.get("/me/applications", requireRole("student"), async (req, res) => {
  const apps = await Application.find({ userId: new Types.ObjectId(req.user!.id) });
  res.json({ applications: apps.map(present) });
});

// Officer / recruiter: the candidates of one drive.
pipelineRouter.get("/drives/:id/pipeline", requireRole("officer", "recruiter"), async (req, res) => {
  const drive = await Drive.findById(parseObjectId(req.params.id, "Drive")).lean();
  if (!drive) throw notFound("Drive");
  const apps = await Application.find({ driveId: drive._id }).sort({ createdAt: 1 }).lean();
  const users = await User.find({ _id: { $in: apps.map((a) => a.userId) } }).select("name branch cgpa").lean();
  const officer = req.user!.role === "officer";
  res.json({
    drive: { id: drive._id, company: drive.company, roleTitle: drive.roleTitle, date: drive.date },
    stages: STAGES,
    applications: apps.map((a) => {
      const u = users.find((x) => String(x._id) === String(a.userId));
      return {
        id: a._id,
        student: { id: a.userId, name: u?.name, branch: u?.branch, cgpa: officer ? u?.cgpa : undefined },
        stage: a.stage,
        stageHistory: a.stageHistory,
        feedback: a.feedback,
        offer: a.offer,
      };
    }),
  });
});

const advanceSchema = z.object({
  stage: z.enum(STAGES),
  note: z.string().max(500).optional(),
  ctc: z.number().positive().max(500).optional(),
});

// Anything that affects a candidacy is an officer action (human oversight), always audited.
pipelineRouter.post("/applications/:id/advance", requireRole("officer"), async (req, res) => {
  const { stage, note, ctc } = advanceSchema.parse(req.body);
  const app = await Application.findById(parseObjectId(req.params.id, "Application"));
  if (!app) throw notFound("Application");
  const from = app.stage as Stage;
  if (!canAdvance(from, stage)) {
    throw new AppError(409, "invalid_stage", `Cannot move an application from ${from} to ${stage}`);
  }
  if (stage === "offered" && !ctc) throw new AppError(400, "ctc_required", "Enter the offered CTC (LPA)");

  app.stage = stage;
  app.stageHistory.push({ stage, at: new Date(), by: req.user!.id, note });
  if (stage === "offered") app.offer = { ctc, status: "offered" };
  if (stage === "joined" && app.offer) app.offer.status = "accepted";
  if (from === "offered" && (stage === "rejected" || stage === "withdrawn") && app.offer) app.offer.status = "declined";
  await app.save();
  await append(req.user!.id, "application.advanced", { applicationId: String(app._id), from, to: stage, note: note ?? null });
  res.json({ application: present(app) });
});

pipelineRouter.post("/applications/:id/feedback", requireRole("recruiter", "officer"), async (req, res) => {
  const { text } = z.object({ text: z.string().min(2).max(1000) }).parse(req.body);
  const app = await Application.findById(parseObjectId(req.params.id, "Application"));
  if (!app) throw notFound("Application");
  app.feedback.push({ by: req.user!.id, byName: req.user!.name, text, at: new Date() });
  await app.save();
  await append(req.user!.id, "application.feedback", { applicationId: String(app._id) });
  res.status(201).json({ ok: true });
});
