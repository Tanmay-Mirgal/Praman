import { Router } from "express";
import { z } from "zod";
import { Types } from "mongoose";
import {
  canonicalLabel,
  driveInputSchema,
  evaluateEligibility,
  freeSlots,
  hashObject,
  normSkill,
  overlaps,
  proposeShortlist,
  QUALIFIER_TEST,
  SKILL_CATALOG,
  type EligibilityResult,
} from "@praman/shared";
import { Application, Decision, Drive, InterviewSlot, User } from "../../db/models";
import { requireAuth } from "../../middleware/auth";
import { requireRole } from "../../middleware/rbac";
import { AppError, notFound, parseObjectId } from "../../util/errors";
import { generateJson } from "../../ai/nvidia";
import { jdPrompt } from "../../ai/prompts";
import { append } from "../audit/audit";
import { loadStudentContext, matchFor } from "./matching";

export const drivesRouter = Router();
drivesRouter.use(requireAuth);

type DriveDoc = InstanceType<typeof Drive>;

const deadlineOf = (d: { deadline?: Date | null; date?: Date | null }): Date | null => d.deadline ?? d.date ?? null;

const driveCard = (d: DriveDoc) => ({
  id: d._id,
  company: d.company,
  roleTitle: d.roleTitle,
  jdText: d.jdText,
  deadline: deadlineOf(d),
  status: d.status,
  requiredSkills: d.requiredSkills,
  preferredSkills: d.preferredSkills,
  minCgpa: d.minCgpa ?? null,
  maxBacklogs: d.maxBacklogs ?? null,
  allowedBranches: d.allowedBranches ?? [],
  ctcLpa: d.ctcLpa ?? null,
  interviewMinutes: d.interviewMinutes,
  interviewer: d.interviewer,
  availability: d.availability,
});

async function evaluateFor(userId: Types.ObjectId, drives: DriveDoc[]) {
  const ctx = await loadStudentContext(userId);
  const held = ctx.views.map((s) => ({ name: s.name, status: s.status }));
  return drives.map((d) => ({
    drive: d,
    result: evaluateEligibility(
      { minCgpa: d.minCgpa, maxBacklogs: d.maxBacklogs, requiredSkills: d.requiredSkills, preferredSkills: d.preferredSkills, allowedBranches: d.allowedBranches ?? [] },
      ctx.academics,
      held,
    ),
    dm: matchFor(ctx, d),
  }));
}

/** What the student sees about a drive's match: score, bucket, each skill's tier, and the qualifier that would close the gap. */
const matchView = (dm: ReturnType<typeof matchFor>) => ({
  score: dm.match.score,
  bucket: dm.match.bucket,
  academics: dm.match.academics,
  mustHave: dm.match.mustHave,
  goodToHave: dm.match.goodToHave,
  missingMustHaves: dm.match.missingMustHaves,
  unverifiedMustHaves: dm.match.unverifiedMustHaves,
  reasons: dm.match.reasons,
});
const qualifierView = (skills: string[] | null) => (skills ? { skills, minutes: QUALIFIER_TEST.minutes, questions: skills.length * QUALIFIER_TEST.questionsPerSkill } : null);

// ---------------------------------------------------------------- student

drivesRouter.get("/me/drives", requireRole("student"), async (req, res) => {
  const uid = new Types.ObjectId(req.user!.id);
  const all = await Drive.find({ status: "published" }).sort({ deadline: 1, date: 1 });
  const [evals, apps, slots] = await Promise.all([
    evaluateFor(uid, all),
    Application.find({ userId: uid }).lean(),
    InterviewSlot.find({ userId: uid, status: "confirmed" }).sort({ start: 1 }).lean(),
  ]);
  const now = Date.now();
  res.json({
    drives: evals.map(({ drive, result, dm }) => {
      const app = apps.find((a) => String(a.driveId) === String(drive._id));
      const dl = deadlineOf(drive);
      return {
        ...driveCard(drive),
        open: !dl || dl.getTime() >= now,
        eligibility: result,
        match: matchView(dm),
        tab: dm.tab,
        qualifier: qualifierView(dm.qualifier),
        application: app ? { id: app._id, stage: app.stage } : null,
        interviews: slots.filter((s) => String(s.driveId) === String(drive._id)).map((s) => ({ id: s._id, start: s.start, end: s.end, interviewer: s.interviewer })),
      };
    }),
  });
});

drivesRouter.post("/me/applications", requireRole("student"), async (req, res) => {
  const { driveId } = z.object({ driveId: z.string() }).parse(req.body);
  const uid = new Types.ObjectId(req.user!.id);
  const drive = await Drive.findOne({ _id: parseObjectId(driveId, "Drive"), status: "published" });
  if (!drive) throw notFound("Drive");
  const dl = deadlineOf(drive);
  if (dl && dl.getTime() < Date.now()) throw new AppError(409, "deadline_passed", "The application deadline for this drive has passed");
  if (await Application.findOne({ userId: uid, driveId: drive._id })) throw new AppError(409, "already_applied", "You already applied to this drive");

  const [{ result, dm }] = await evaluateFor(uid, [drive]);
  // Academic rules decide eligibility. Skills no longer block outright: the weighted match decides whether the drive is open.
  const academicFails = result.reasons.filter((r) => r.ruleId !== "required_skills" && r.status === "not_met");
  if (academicFails.length) {
    throw new AppError(403, "not_eligible", `You do not meet this drive's requirements. ${academicFails.map((r) => r.message.replace(/^Not met: /, "")).join(" ")}`);
  }
  if (dm.tab !== "ready") {
    const gap = dm.match.unverifiedMustHaves.length ? ` Skills to prove: ${dm.match.unverifiedMustHaves.join(", ")}.` : "";
    throw new AppError(403, "not_ready", `This drive is not open to you yet.${gap}${dm.qualifier ? " You can unlock it with a 10-minute qualifier." : ""}`, { missingMustHaves: dm.match.missingMustHaves, unverifiedMustHaves: dm.match.unverifiedMustHaves, qualifier: dm.qualifier });
  }
  const user = await User.findById(uid).lean();
  const snapshot = {
    cgpa: user?.cgpa ?? null,
    backlogs: user?.backlogs ?? null,
    criteria: { minCgpa: drive.minCgpa ?? null, maxBacklogs: drive.maxBacklogs ?? null, required: drive.requiredSkills, preferred: drive.preferredSkills },
    skills: [...result.required, ...result.preferred],
    match: { score: dm.match.score, bucket: dm.match.bucket, mustHave: dm.match.mustHave, goodToHave: dm.match.goodToHave },
  };
  const decision = await Decision.create({
    userId: uid,
    driveId: drive._id,
    inputSnapshot: snapshot,
    inputHash: hashObject(snapshot),
    eligible: true,
    verdict: result.verdict,
    reasons: result.reasons,
  });
  const app = await Application.create({
    userId: uid,
    driveId: drive._id,
    stage: "applied",
    stageHistory: [{ stage: "applied", at: new Date(), by: req.user!.id }],
    verdictAtApply: result.verdict,
    match: { score: dm.match.score, bucket: dm.match.bucket, at: new Date() },
    decisionId: decision._id,
  });
  await append(req.user!.id, "application.created", { applicationId: String(app._id), driveId: String(drive._id), verdict: result.verdict });
  res.status(201).json({ application: { id: app._id, stage: app.stage } });
});

// Why a student was not shortlisted and what to do about it. Built from the same eligibility rules, never from a guess.
drivesRouter.get("/me/applications/:id/gap-report", requireRole("student"), async (req, res) => {
  const uid = new Types.ObjectId(req.user!.id);
  const app = await Application.findOne({ _id: parseObjectId(req.params.id, "Application"), userId: uid });
  if (!app) throw notFound("Application");
  const drive = await Drive.findById(app.driveId);
  if (!drive) throw notFound("Drive");
  const [{ result }] = await evaluateFor(uid, [drive]);
  const gaps = [
    ...result.required.map((m) => ({ ...m, kind: "required" as const })),
    ...result.preferred.map((m) => ({ ...m, kind: "preferred" as const })),
  ]
    .filter((m) => !m.matched || m.status === "self_declared")
    .map((m) => ({
      skill: m.skill,
      kind: m.kind,
      state: m.matched ? ("self_declared" as const) : ("missing" as const),
      fix: m.matched
        ? `You list ${m.skill} but nothing proves it. Link it to a project or pass a ${m.skill} practice assessment.`
        : `Add ${m.skill} to your profile and build a small project that uses it.`,
    }));
  const last = app.stageHistory[app.stageHistory.length - 1];
  res.json({
    company: drive.company,
    roleTitle: drive.roleTitle,
    stage: app.stage,
    officerNote: app.stage === "rejected" ? (last?.note ?? null) : null,
    gaps,
    records: result.reasons.filter((r) => r.ruleId !== "required_skills" && r.status !== "met").map((r) => r.message),
  });
});

// ---------------------------------------------------------------- officer: drives

const officer = requireRole("officer");

drivesRouter.get("/drives", officer, async (_req, res) => {
  const drives = await Drive.find().sort({ createdAt: -1 });
  const counts = await Application.aggregate<{ _id: Types.ObjectId; n: number; shortlisted: number }>([
    { $group: { _id: "$driveId", n: { $sum: 1 }, shortlisted: { $sum: { $cond: [{ $in: ["$stage", ["shortlisted", "interview_scheduled"]] }, 1, 0] } } } },
  ]);
  const c = new Map(counts.map((x) => [String(x._id), x]));
  res.json({
    drives: drives.map((d) => ({ ...driveCard(d), applications: c.get(String(d._id))?.n ?? 0, shortlisted: c.get(String(d._id))?.shortlisted ?? 0 })),
  });
});

// AI suggests required and preferred skills. Nothing is saved: the officer reviews and edits before creating the drive.
drivesRouter.post("/drives/analyze", officer, async (req, res) => {
  const { jdText } = z.object({ jdText: z.string().trim().min(20).max(20000) }).parse(req.body);
  const labels = SKILL_CATALOG.map((s) => s.label);
  const schema = z.object({ required: z.array(z.string()).max(20).default([]), preferred: z.array(z.string()).max(20).default([]) });
  const ai = await generateJson("jd", jdPrompt(jdText, labels), schema, { jdText, catalogLabels: labels });
  const required = [...new Set((ai.data.required ?? []).map(canonicalLabel))].slice(0, 10);
  const preferred = [...new Set((ai.data.preferred ?? []).map(canonicalLabel))].filter((p) => !required.some((r) => normSkill(r) === normSkill(p))).slice(0, 10);
  res.json({ required, preferred, source: ai.source === "live" ? "ai" : ai.source === "cache" ? "ai" : "template", model: ai.model });
});

drivesRouter.post("/drives", officer, async (req, res) => {
  const body = driveInputSchema.extend({ publish: z.boolean().default(false), suggestedBy: z.enum(["ai", "template", "officer"]).optional() }).parse(req.body);
  const { publish, suggestedBy, ...rest } = body;
  for (const w of rest.availability) if (w.end <= w.start) throw new AppError(400, "bad_availability", "Each availability window must end after it starts");
  if (publish && rest.deadline.getTime() < Date.now()) throw new AppError(400, "deadline_in_past", "The application deadline must be in the future");
  const drive = await Drive.create({
    ...rest,
    requiredSkills: rest.requiredSkills.map(canonicalLabel),
    preferredSkills: rest.preferredSkills.map(canonicalLabel),
    status: publish ? "published" : "draft",
    publishedAt: publish ? new Date() : undefined,
    publishedBy: publish ? new Types.ObjectId(req.user!.id) : undefined,
    suggestedBy: suggestedBy === "template" ? "fixture" : (suggestedBy ?? "officer"),
  });
  await append(req.user!.id, publish ? "drive.published" : "drive.drafted", { driveId: String(drive._id), company: drive.company });
  res.status(201).json({ drive: driveCard(drive) });
});

// Edit a draft or published drive. Students are always checked against the current rules (each application keeps the
// snapshot it was decided on), and the audit log records which fields changed, not their content.
drivesRouter.patch("/drives/:id", officer, async (req, res) => {
  const body = driveInputSchema.parse(req.body);
  const drive = await Drive.findById(parseObjectId(req.params.id, "Drive"));
  if (!drive) throw notFound("Drive");
  for (const w of body.availability) if (w.end <= w.start) throw new AppError(400, "bad_availability", "Each availability window must end after it starts");
  const before = deadlineOf(drive);
  const deadlineChanged = !before || before.getTime() !== body.deadline.getTime();
  if (drive.status === "published" && deadlineChanged && body.deadline.getTime() < Date.now()) throw new AppError(400, "deadline_in_past", "The application deadline must be in the future");

  const required = body.requiredSkills.map(canonicalLabel);
  const preferred = body.preferredSkills.map(canonicalLabel);
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const changed = [
    ["company", drive.company, body.company],
    ["roleTitle", drive.roleTitle, body.roleTitle],
    ["jdText", drive.jdText, body.jdText],
    ["deadline", before?.toISOString() ?? null, body.deadline.toISOString()],
    ["interviewMinutes", drive.interviewMinutes, body.interviewMinutes],
    ["interviewer", drive.interviewer ?? "", body.interviewer],
    ["requiredSkills", drive.requiredSkills, required],
    ["preferredSkills", drive.preferredSkills, preferred],
    ["minCgpa", drive.minCgpa ?? null, body.minCgpa ?? null],
    ["maxBacklogs", drive.maxBacklogs ?? null, body.maxBacklogs ?? null],
    ["allowedBranches", drive.allowedBranches ?? [], body.allowedBranches],
    ["ctcLpa", drive.ctcLpa ?? null, body.ctcLpa ?? null],
    ["availability", drive.availability.map((w) => [w.start?.toISOString(), w.end?.toISOString()]), body.availability.map((w) => [w.start.toISOString(), w.end.toISOString()])],
  ]
    .filter(([, a, b]) => !same(a, b))
    .map(([name]) => name as string);

  drive.set({
    company: body.company,
    roleTitle: body.roleTitle,
    jdText: body.jdText,
    deadline: body.deadline,
    interviewMinutes: body.interviewMinutes,
    interviewer: body.interviewer,
    availability: body.availability,
    requiredSkills: required,
    preferredSkills: preferred,
    minCgpa: body.minCgpa ?? null,
    maxBacklogs: body.maxBacklogs ?? null,
    allowedBranches: body.allowedBranches,
    ctcLpa: body.ctcLpa ?? null,
  });
  await drive.save();
  if (changed.length) await append(req.user!.id, "drive.edited", { driveId: String(drive._id), fields: changed });
  res.json({ drive: driveCard(drive), changed, applications: await Application.countDocuments({ driveId: drive._id }) });
});

drivesRouter.post("/drives/:id/publish", officer, async (req, res) => {
  const drive = await Drive.findById(parseObjectId(req.params.id, "Drive"));
  if (!drive) throw notFound("Drive");
  const dl = deadlineOf(drive);
  if (!dl || dl.getTime() < Date.now()) throw new AppError(400, "deadline_in_past", "The application deadline must be in the future");
  drive.status = "published";
  drive.publishedAt = new Date();
  drive.publishedBy = new Types.ObjectId(req.user!.id);
  await drive.save();
  await append(req.user!.id, "drive.published", { driveId: String(drive._id) });
  res.json({ drive: driveCard(drive) });
});

// ---------------------------------------------------------------- officer: applications, shortlist, interviews

async function driveApplicants(drive: DriveDoc) {
  const apps = await Application.find({ driveId: drive._id }).sort({ createdAt: 1 });
  const evals = await Promise.all(
    apps.map(async (a) => {
      const [{ result }] = await evaluateFor(a.userId, [drive]);
      return { app: a, result };
    }),
  );
  const users = await User.find({ _id: { $in: apps.map((a) => a.userId) } }).lean();
  const u = new Map(users.map((x) => [String(x._id), x]));
  return evals.map(({ app, result }) => ({ app, result, user: u.get(String(app.userId)) }));
}

drivesRouter.get("/drives/:id/applications", officer, async (req, res) => {
  const drive = await Drive.findById(parseObjectId(req.params.id, "Drive"));
  if (!drive) throw notFound("Drive");
  const [rows, slots] = await Promise.all([driveApplicants(drive), InterviewSlot.find({ driveId: drive._id, status: "confirmed" }).lean()]);
  res.json({
    drive: driveCard(drive),
    applications: rows.map(({ app, result, user }) => ({
      id: app._id,
      stage: app.stage,
      appliedAt: app.createdAt,
      verdictAtApply: app.verdictAtApply ?? null,
      proposal: app.proposal ?? null,
      student: { id: app.userId, name: user?.name ?? "Student", branch: user?.branch ?? null, gradYear: user?.gradYear ?? null },
      eligibility: result,
      interview: slots.filter((s) => String(s.applicationId) === String(app._id)).map((s) => ({ id: s._id, start: s.start, end: s.end })).at(0) ?? null,
    })),
  });
});

drivesRouter.post("/drives/:id/shortlist/propose", officer, async (req, res) => {
  const drive = await Drive.findById(parseObjectId(req.params.id, "Drive"));
  if (!drive) throw notFound("Drive");
  const rows = await driveApplicants(drive);
  const open = rows.filter((r) => r.app.stage === "applied");
  const proposal = proposeShortlist(
    open.map((r) => ({ applicationId: String(r.app._id), name: r.user?.name ?? "Student", result: r.result, appliedAt: r.app.createdAt })),
    z.coerce.number().int().min(1).max(100).default(10).parse(req.body?.limit),
  );
  res.json({ ...proposal, sampleSize: open.length });
});

drivesRouter.post("/drives/:id/shortlist/approve", officer, async (req, res) => {
  const { applicationIds, note } = z.object({ applicationIds: z.array(z.string()).min(1).max(200), note: z.string().max(300).optional() }).parse(req.body);
  const drive = await Drive.findById(parseObjectId(req.params.id, "Drive"));
  if (!drive) throw notFound("Drive");
  const rows = await driveApplicants(drive);
  const proposal = proposeShortlist(
    rows.filter((r) => r.app.stage === "applied").map((r) => ({ applicationId: String(r.app._id), name: r.user?.name ?? "Student", result: r.result, appliedAt: r.app.createdAt })),
    1000,
  );
  const byId = new Map(proposal.proposed.map((p) => [p.applicationId, p]));
  let approved = 0;
  for (const id of applicationIds) {
    const row = rows.find((r) => String(r.app._id) === id);
    if (!row || row.app.stage !== "applied") continue;
    const p = byId.get(id);
    row.app.stage = "shortlisted";
    row.app.stageHistory.push({ stage: "shortlisted", at: new Date(), by: req.user!.id, note });
    if (p) row.app.proposal = { score: p.score, reasons: p.reasons, proposedAt: new Date() };
    await row.app.save();
    approved++;
    await append(req.user!.id, "shortlist.approved", { applicationId: id, driveId: String(drive._id), proposed: Boolean(p) });
  }
  res.json({ approved });
});

drivesRouter.post("/applications/:id/reject", officer, async (req, res) => {
  const { note } = z.object({ note: z.string().max(300).optional() }).parse(req.body ?? {});
  const app = await Application.findById(parseObjectId(req.params.id, "Application"));
  if (!app) throw notFound("Application");
  if (["rejected", "withdrawn"].includes(app.stage)) throw new AppError(409, "invalid_stage", "This application is already closed");
  app.stage = "rejected";
  app.stageHistory.push({ stage: "rejected", at: new Date(), by: req.user!.id, note });
  await app.save();
  await InterviewSlot.updateMany({ applicationId: app._id }, { $set: { status: "cancelled" } });
  await append(req.user!.id, "application.rejected", { applicationId: String(app._id), note: note ?? null });
  res.json({ ok: true });
});

const range = (s: { start: Date; end: Date }) => ({ start: s.start, end: s.end });

/** Conflicts for one proposed slot: the student's other interviews and the interviewer's. */
async function conflictsFor(drive: DriveDoc, userId: Types.ObjectId, slot: { start: Date; end: Date }, ignoreApplication?: Types.ObjectId) {
  const out: string[] = [];
  const clash = { status: "confirmed", start: { $lt: slot.end }, end: { $gt: slot.start } } as const;
  const student = await InterviewSlot.findOne({ ...clash, userId, ...(ignoreApplication ? { applicationId: { $ne: ignoreApplication } } : {}) }).lean();
  if (student) out.push("The student already has an interview in this time");
  if (drive.interviewer) {
    const iv = await InterviewSlot.findOne({ ...clash, interviewer: drive.interviewer, ...(ignoreApplication ? { applicationId: { $ne: ignoreApplication } } : {}) }).lean();
    if (iv) out.push(`${drive.interviewer} is already booked in this time`);
  }
  if (drive.availability.length && !drive.availability.some((w) => w.start && w.end && slot.start >= w.start && slot.end <= w.end)) {
    out.push("The slot is outside the interview availability for this drive");
  }
  return out;
}

drivesRouter.post("/drives/:id/slots/suggest", officer, async (req, res) => {
  const drive = await Drive.findById(parseObjectId(req.params.id, "Drive"));
  if (!drive) throw notFound("Drive");
  if (!drive.availability.length) throw new AppError(409, "no_availability", "Add interview availability to this drive first");
  const pending = await Application.find({ driveId: drive._id, stage: "shortlisted" }).sort({ updatedAt: 1 });
  const users = await User.find({ _id: { $in: pending.map((a) => a.userId) } }).lean();
  const name = new Map(users.map((u) => [String(u._id), u.name]));

  const existing = await InterviewSlot.find({ status: "confirmed", end: { $gt: new Date() } }).lean();
  const windows = drive.availability.filter((w) => w.start && w.end).map((w) => ({ start: w.start!, end: w.end! }));
  const taken: Array<{ start: Date; end: Date }> = [];
  const suggestions = [];
  for (const a of pending) {
    // busy = this interviewer's interviews everywhere + this student's interviews + slots already suggested in this batch
    const busy = [
      ...existing.filter((s) => (drive.interviewer && s.interviewer === drive.interviewer) || String(s.userId) === String(a.userId)).map(range),
      ...taken,
    ];
    const [slot] = freeSlots(windows, drive.interviewMinutes, busy, 1);
    if (slot) {
      taken.push(slot);
      suggestions.push({ applicationId: String(a._id), name: name.get(String(a.userId)) ?? "Student", start: slot.start, end: slot.end });
    } else {
      suggestions.push({ applicationId: String(a._id), name: name.get(String(a.userId)) ?? "Student", start: null, end: null });
    }
  }
  res.json({ minutes: drive.interviewMinutes, interviewer: drive.interviewer, suggestions });
});

// Conflicts are rechecked here, at save time, not trusted from the earlier suggestion.
drivesRouter.post("/drives/:id/slots", officer, async (req, res) => {
  const { slots } = z
    .object({ slots: z.array(z.object({ applicationId: z.string(), start: z.coerce.date(), end: z.coerce.date() })).min(1).max(100) })
    .parse(req.body);
  const drive = await Drive.findById(parseObjectId(req.params.id, "Drive"));
  if (!drive) throw notFound("Drive");

  const problems: Array<{ applicationId: string; problems: string[] }> = [];
  const accepted: typeof slots = [];
  const apps = new Map<string, InstanceType<typeof Application>>();
  for (const s of slots) {
    const app = await Application.findOne({ _id: parseObjectId(s.applicationId, "Application"), driveId: drive._id });
    if (!app) throw notFound("Application");
    apps.set(s.applicationId, app);
    const found: string[] = [];
    if (!["shortlisted", "interview_scheduled"].includes(app.stage)) found.push("Only shortlisted students can be scheduled");
    if (s.end <= s.start) found.push("The slot must end after it starts");
    else {
      found.push(...(await conflictsFor(drive, app.userId, s, app._id)));
      for (const other of accepted) {
        const oa = apps.get(other.applicationId)!;
        if (overlaps(s, other) && (String(oa.userId) === String(app.userId) || Boolean(drive.interviewer))) {
          found.push(drive.interviewer ? `Overlaps another slot in this batch with ${drive.interviewer}` : "Overlaps another slot for the same student in this batch");
        }
      }
    }
    if (found.length) problems.push({ applicationId: s.applicationId, problems: [...new Set(found)] });
    else accepted.push(s);
  }
  if (problems.length) throw new AppError(409, "slot_conflict", "Some slots clash and nothing was saved", problems);

  for (const s of accepted) {
    const app = apps.get(s.applicationId)!;
    await InterviewSlot.updateMany({ applicationId: app._id, status: "confirmed" }, { $set: { status: "cancelled" } });
    await InterviewSlot.create({ driveId: drive._id, applicationId: app._id, userId: app.userId, interviewer: drive.interviewer, start: s.start, end: s.end, createdBy: new Types.ObjectId(req.user!.id) });
    if (app.stage !== "interview_scheduled") {
      app.stage = "interview_scheduled";
      app.stageHistory.push({ stage: "interview_scheduled", at: new Date(), by: req.user!.id, note: s.start.toISOString() });
      await app.save();
    }
    await append(req.user!.id, "interview.scheduled", { applicationId: String(app._id), start: s.start.toISOString() });
  }
  res.status(201).json({ scheduled: accepted.length });
});

drivesRouter.delete("/slots/:id", officer, async (req, res) => {
  const slot = await InterviewSlot.findById(parseObjectId(req.params.id, "Slot"));
  if (!slot) throw notFound("Slot");
  slot.status = "cancelled";
  await slot.save();
  await Application.updateOne({ _id: slot.applicationId, stage: "interview_scheduled" }, { $set: { stage: "shortlisted" } });
  await append(req.user!.id, "interview.cancelled", { slotId: String(slot._id) });
  res.json({ ok: true });
});

// Student-facing: all my confirmed interviews.
drivesRouter.get("/me/interviews", requireRole("student"), async (req, res) => {
  const slots = await InterviewSlot.find({ userId: new Types.ObjectId(req.user!.id), status: "confirmed" }).sort({ start: 1 }).lean();
  const drives = await Drive.find({ _id: { $in: slots.map((s) => s.driveId) } }).lean();
  const d = new Map(drives.map((x) => [String(x._id), x]));
  res.json({
    interviews: slots.map((s) => ({ id: s._id, start: s.start, end: s.end, interviewer: s.interviewer, company: d.get(String(s.driveId))?.company, roleTitle: d.get(String(s.driveId))?.roleTitle, driveId: s.driveId })),
  });
});

export type { EligibilityResult };
