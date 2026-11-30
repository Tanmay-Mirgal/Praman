import { Router } from "express";
import { z } from "zod";
import { Types } from "mongoose";
import {
  buildIcs,
  meetingUrlSchema,
  offerBodySchema,
  canonicalLabel,
  appealableRules,
  canAppeal,
  compareMatches,
  driveInputSchema,
  driveTab,
  EMAIL_QUEUE,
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
import { AiMockReport, AiMockSession, Appeal, Application, Decision, Drive, EmailJob, InterviewSlot, User } from "../../db/models";
import { requireAuth } from "../../middleware/auth";
import { requireRole } from "../../middleware/rbac";
import { AppError, notFound, parseObjectId } from "../../util/errors";
import { generateJson } from "../../ai/nvidia";
import { jdPrompt } from "../../ai/prompts";
import { append } from "../audit/audit";
import { loadStudentContext, loadStudentContexts, matchFor, matchInputFrom, type StudentContext } from "./matching";
import { assertEmailConfigured, emailConfigured, mailFrom } from "../email/mailer";
import { enqueueBatch, type Recipient } from "../email/queue";
import { cleanSubject, defaultShortlistSubject, INTERVIEW_TEMPLATE, renderShortlistEmail, SHORTLIST_TEMPLATE } from "../email/templates";
import { csvCell } from "../../util/csv";
import { slotEvent } from "./interviewCalendar";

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
  meetingUrl: d.meetingUrl ?? "",
  availability: d.availability,
});

function evaluateWith(ctx: StudentContext, drives: DriveDoc[]) {
  const held = ctx.views.map((s) => ({ name: s.name, status: s.status }));
  return drives.map((d) => ({
    drive: d,
    result: evaluateEligibility(
      { minCgpa: d.minCgpa, maxBacklogs: d.maxBacklogs, requiredSkills: d.requiredSkills, preferredSkills: d.preferredSkills, allowedBranches: d.allowedBranches ?? [] },
      ctx.academics,
      held,
    ),
    dm: matchFor(ctx, d),
    ctx,
  }));
}

export async function evaluateFor(userId: Types.ObjectId, drives: DriveDoc[]) {
  return evaluateWith(await loadStudentContext(userId), drives);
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
  const [evals, apps, slots, appeals] = await Promise.all([
    evaluateFor(uid, all),
    Application.find({ userId: uid }).lean(),
    InterviewSlot.find({ userId: uid, status: "confirmed" }).sort({ start: 1 }).lean(),
    Appeal.find({ studentId: uid, active: true }).lean(),
  ]);
  const now = Date.now();
  res.json({
    drives: evals.map(({ drive, result, dm, ctx }) => {
      const app = apps.find((a) => String(a.driveId) === String(drive._id));
      const appeal = appeals.find((a) => String(a.driveId) === String(drive._id));
      const dl = deadlineOf(drive);
      // An accepted appeal waives the academic rules for this drive, so it is judged on skills alone.
      const waived = appeal?.status === "accepted" ? driveTab({ ...matchInputFrom(ctx, drive), academics: "met" }) : null;
      return {
        ...driveCard(drive),
        open: !dl || dl.getTime() >= now,
        eligibility: result,
        match: matchView(dm),
        tab: waived?.tab ?? dm.tab,
        qualifier: qualifierView(waived ? waived.qualifier : dm.qualifier),
        appeal: appeal ? { id: String(appeal._id), status: appeal.status, ruleId: appeal.ruleId, decisionNote: appeal.decisionNote ?? null } : null,
        appealable: !appeal && !app && canAppeal({ status: drive.status, deadline: dl }, new Date()) ? appealableRules(result) : [],
        application: app ? { id: app._id, stage: app.stage } : null,
        interviews: slots.filter((s) => String(s.driveId) === String(drive._id)).map((s) => ({ id: s._id, start: s.start, end: s.end, interviewer: s.interviewer, meetingUrl: s.meetingUrl ?? "" })),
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

  const [{ result, dm, ctx }] = await evaluateFor(uid, [drive]);
  // Academic rules decide eligibility. Skills no longer block outright: the weighted match decides whether the drive is open.
  const academicFails = result.reasons.filter((r) => r.ruleId !== "required_skills" && r.status === "not_met");
  // An officer's accepted appeal waives the academic rules for this one drive. It never waives the skill requirement.
  const exception = academicFails.length ? await Appeal.findOne({ driveId: drive._id, studentId: uid, status: "accepted" }).lean() : null;
  if (academicFails.length && !exception) {
    throw new AppError(403, "not_eligible", `You do not meet this drive's requirements. ${academicFails.map((r) => r.message.replace(/^Not met: /, "")).join(" ")}`);
  }
  const tab = exception ? driveTab({ ...matchInputFrom(ctx, drive), academics: "met" }).tab : dm.tab;
  if (tab !== "ready") {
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
    ...(exception ? { exception: { appealId: String(exception._id), ruleId: exception.ruleId } } : {}),
  };
  const decision = await Decision.create({
    userId: uid,
    driveId: drive._id,
    inputSnapshot: snapshot,
    inputHash: hashObject(snapshot),
    eligible: true,
    verdict: result.verdict,
    reasons: result.reasons,
    ...(exception ? { overrideReason: `appeal:${exception._id}` } : {}),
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
  await append(req.user!.id, "application.created", { applicationId: String(app._id), driveId: String(drive._id), verdict: result.verdict, ...(exception ? { exceptionAppealId: String(exception._id) } : {}) });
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
    ["meetingUrl", drive.meetingUrl ?? "", body.meetingUrl === undefined ? (drive.meetingUrl ?? "") : body.meetingUrl],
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
    meetingUrl: body.meetingUrl === undefined ? drive.meetingUrl : body.meetingUrl,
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
  const ids = apps.map((a) => a.userId);
  const [ctxs, users] = await Promise.all([loadStudentContexts(ids), User.find({ _id: { $in: ids } }).lean()]);
  const u = new Map(users.map((x) => [String(x._id), x]));
  return apps.map((app) => {
    const [{ result, dm, ctx }] = evaluateWith(ctxs.get(String(app.userId))!, [drive]);
    return { app, result, dm, ctx, user: u.get(String(app.userId)) };
  });
}

const BUCKET_RANK = { auto_shortlisted: 0, borderline: 1, below_threshold: 2 } as const;
/** A usable address, or null (erased students and placeholder addresses have none). */
export const emailOf = (u: { email?: string | null; collegeEmail?: string | null; erasedAt?: Date | null } | undefined): string | null => {
  if (!u || u.erasedAt) return null;
  const ok = (e?: string | null) => (e && !e.endsWith("@erased.invalid") ? e : null);
  return ok(u.collegeEmail) ?? ok(u.email);
};
const verifiedCount = (ctx: { views: Array<{ tier: string }> }) => ctx.views.filter((v) => v.tier === "verified").length;

drivesRouter.get("/drives/:id/applications", officer, async (req, res) => {
  const drive = await Drive.findById(parseObjectId(req.params.id, "Drive"));
  if (!drive) throw notFound("Drive");
  const [rows, slots] = await Promise.all([driveApplicants(drive), InterviewSlot.find({ driveId: drive._id, status: "confirmed" }).lean()]);
  rows.sort((x, y) => BUCKET_RANK[x.dm.match.bucket] - BUCKET_RANK[y.dm.match.bucket] || compareMatches(x.dm.match, y.dm.match));
  const buckets = { auto_shortlisted: 0, borderline: 0, below_threshold: 0 };
  for (const r of rows) buckets[r.dm.match.bucket]++;
  res.json({
    drive: driveCard(drive),
    buckets,
    applications: rows.map(({ app, result, dm, ctx, user }) => ({
      id: app._id,
      stage: app.stage,
      appliedAt: app.createdAt,
      verdictAtApply: app.verdictAtApply ?? null,
      proposal: app.proposal ?? null,
      student: { id: app.userId, name: user?.name ?? "Student", branch: user?.branch ?? null, gradYear: user?.gradYear ?? null, cgpa: user?.academicConfirmedAt ? (user.cgpa ?? null) : null, academicsConfirmed: Boolean(user?.academicConfirmedAt), email: emailOf(user), verifiedCount: verifiedCount(ctx) },
      eligibility: result,
      match: matchView(dm),
      matchAtApply: app.match ? { score: app.match.score, bucket: app.match.bucket } : null,
      interview: slots.filter((s) => String(s.applicationId) === String(app._id)).map((s) => ({ id: s._id, start: s.start, end: s.end })).at(0) ?? null,
      offer: app.offer?.ctc != null ? { ctcLpa: app.offer.ctc, status: app.offer.status ?? "offered" } : null,
    })),
  });
});

// What an officer needs to judge one applicant at a glance: verified skills with their evidence, academics, and (only if the student opted in) the mock interview summary.
drivesRouter.get("/drives/:id/applications/:appId/proof", officer, async (req, res) => {
  const drive = await Drive.findById(parseObjectId(req.params.id, "Drive"));
  if (!drive) throw notFound("Drive");
  const app = await Application.findOne({ _id: parseObjectId(req.params.appId, "Application"), driveId: drive._id });
  if (!app) throw notFound("Application");
  const [user, ctx] = await Promise.all([User.findById(app.userId).lean(), loadStudentContext(app.userId)]);
  // The mock interview is private unless the student opts in (see `mock` below), so its evidence lines are never listed here.
  const pick = (tier: string) => ctx.views.filter((v) => v.tier === tier).map((v) => ({ name: v.name, evidences: v.evidences.filter((e) => e.source !== "mock_interview") }));
  let mock: { shared: false } | { shared: true; overall: number | null; rounds: unknown; completedAt: Date | null } = { shared: false };
  if (user?.shareMockSummary) {
    const session = await AiMockSession.findOne({ userId: app.userId, state: "COMPLETED" }).sort({ completedAt: -1 }).lean();
    const report = session ? await AiMockReport.findOne({ sessionId: session._id }).lean() : null;
    const summary = (report?.data as { summary?: { overall?: number; rounds?: unknown } } | undefined)?.summary;
    mock = { shared: true, overall: summary?.overall ?? null, rounds: summary?.rounds ?? null, completedAt: session?.completedAt ?? null };
  }
  res.json({
    student: { id: app.userId, name: user?.name ?? "Student", branch: user?.branch ?? null, gradYear: user?.gradYear ?? null, targetRole: user?.targetRole ?? null },
    academics: {
      confirmed: user?.academicConfirmedAt ? { cgpa: user.cgpa ?? null, backlogs: user.backlogs ?? null, at: user.academicConfirmedAt } : null,
      entered: { cgpa: user?.selfCgpa ?? null, backlogs: user?.selfBacklogs ?? null },
    },
    match: matchView(matchFor(ctx, drive)),
    verified: pick("verified"),
    projectBacked: pick("project_backed"),
    claimedCount: ctx.views.filter((v) => v.tier === "claimed").length,
    mock,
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

// ---- Shortlist approval: review first, then confirm. Preview changes nothing; confirm shortlists and queues the emails.

type Issue = "no_email" | "erased" | "already_notified" | "academics_unconfirmed" | "not_open";
const BLOCKING: Issue[] = ["no_email", "erased", "already_notified", "not_open"];

const selectionBody = z.object({ applicationIds: z.array(z.string()).max(EMAIL_QUEUE.maxRecipients).optional(), topN: z.coerce.number().int().min(1).max(EMAIL_QUEUE.maxRecipients).optional() });

drivesRouter.post("/drives/:id/shortlist/preview", officer, async (req, res) => {
  const body = selectionBody.parse(req.body ?? {});
  const drive = await Drive.findById(parseObjectId(req.params.id, "Drive"));
  if (!drive) throw notFound("Drive");
  const rows = await driveApplicants(drive);
  rows.sort((x, y) => BUCKET_RANK[x.dm.match.bucket] - BUCKET_RANK[y.dm.match.bucket] || compareMatches(x.dm.match, y.dm.match));
  let chosen = rows;
  if (body.applicationIds) chosen = rows.filter((r) => body.applicationIds!.includes(String(r.app._id)));
  else if (body.topN) chosen = rows.filter((r) => r.app.stage === "applied").slice(0, body.topN);
  else chosen = rows.filter((r) => r.app.stage === "applied" && r.dm.match.bucket === "auto_shortlisted");
  const existing = new Set((await EmailJob.find({ driveId: drive._id, templateType: SHORTLIST_TEMPLATE }).select("studentId").lean()).map((j) => String(j.studentId)));
  const recipients = chosen.map(({ app, dm, ctx, user }) => {
    const email = emailOf(user);
    const issues: Issue[] = [];
    if (!["applied", "shortlisted"].includes(app.stage)) issues.push("not_open");
    if (user?.erasedAt) issues.push("erased");
    else if (!email) issues.push("no_email");
    if (existing.has(String(app.userId))) issues.push("already_notified");
    if (dm.match.academics === "needs_confirmation") issues.push("academics_unconfirmed");
    return { applicationId: String(app._id), studentId: String(app.userId), name: user?.name ?? "Student", branch: user?.branch ?? null, gradYear: user?.gradYear ?? null, cgpa: user?.academicConfirmedAt ? (user.cgpa ?? null) : null, matchScore: dm.match.score, bucket: dm.match.bucket, verifiedCount: verifiedCount(ctx), email, issues };
  });
  const sample = renderShortlistEmail({ company: drive.company, roleTitle: drive.roleTitle, studentName: recipients[0]?.name ?? "Student", officerName: req.user!.name });
  const willEmail = recipients.filter((r) => !r.issues.some((i) => BLOCKING.includes(i))).length;
  res.json({
    recipients,
    email: { ...sample, from: mailFrom() || null, replyTo: (await User.findById(req.user!.id).lean())?.email ?? null },
    counts: { selected: recipients.length, willEmail, skipped: recipients.length - willEmail },
    emailConfigured: emailConfigured(),
  });
});

const confirmBody = z.object({
  applicationIds: z.array(z.string()).min(1).max(EMAIL_QUEUE.maxRecipients),
  subject: z.string().max(300).optional(),
  note: z.string().max(1000).optional(),
  notify: z.boolean().default(true),
});

drivesRouter.post("/drives/:id/shortlist/confirm", officer, async (req, res) => {
  const body = confirmBody.parse(req.body);
  if (body.notify) assertEmailConfigured(); // before any change: a missing mail setup must not half-apply an approval
  const drive = await Drive.findById(parseObjectId(req.params.id, "Drive"));
  if (!drive) throw notFound("Drive");
  const rows = await driveApplicants(drive);
  const byId = new Map(rows.map((r) => [String(r.app._id), r]));
  const skipped: Array<{ applicationId: string; reason: string }> = [];
  const recipients: Recipient[] = [];
  let shortlisted = 0;
  for (const id of [...new Set(body.applicationIds)]) {
    const row = byId.get(id);
    if (!row) {
      skipped.push({ applicationId: id, reason: "not_found" });
      continue;
    }
    const { app, dm, user } = row;
    if (!["applied", "shortlisted"].includes(app.stage)) {
      skipped.push({ applicationId: id, reason: "not_open" });
      continue;
    }
    if (user?.erasedAt) {
      skipped.push({ applicationId: id, reason: "erased" });
      continue;
    }
    // Atomic: only one of two parallel confirms moves an application out of "applied".
    const moved = await Application.updateOne(
      { _id: app._id, stage: "applied" },
      { $set: { stage: "shortlisted", proposal: { score: dm.match.score, reasons: dm.match.reasons, proposedAt: new Date() } }, $push: { stageHistory: { stage: "shortlisted", at: new Date(), by: req.user!.id, note: "Approved after review" } } },
    );
    if (moved.modifiedCount) {
      shortlisted++;
      await append(req.user!.id, "shortlist.approved", { applicationId: id, driveId: String(drive._id), bucket: dm.match.bucket, reviewed: true });
    }
    const to = emailOf(user);
    if (body.notify) {
      if (to) recipients.push({ studentId: app.userId, applicationId: app._id, to });
      else skipped.push({ applicationId: id, reason: "no_email" });
    }
  }
  let batch: { batchId: string | null; queued: number; alreadyQueued: number } = { batchId: null, queued: 0, alreadyQueued: 0 };
  if (body.notify && recipients.length) {
    const subject = cleanSubject(body.subject ?? "") || defaultShortlistSubject(drive.company, drive.roleTitle);
    batch = await enqueueBatch({ driveId: drive._id, createdBy: req.user!.id, templateType: SHORTLIST_TEMPLATE, subject, note: (body.note ?? "").trim(), recipients });
  }
  await append(req.user!.id, "shortlist.confirmed", { driveId: String(drive._id), shortlisted, queued: batch.queued, alreadyQueued: batch.alreadyQueued, skipped: skipped.length, notify: body.notify });
  res.status(202).json({ shortlisted, ...batch, skipped });
});

drivesRouter.post("/drives/:id/shortlist/export", officer, async (req, res) => {
  const { applicationIds } = z.object({ applicationIds: z.array(z.string()).min(1).max(EMAIL_QUEUE.maxRecipients) }).parse(req.body);
  const drive = await Drive.findById(parseObjectId(req.params.id, "Drive"));
  if (!drive) throw notFound("Drive");
  const rows = (await driveApplicants(drive)).filter((r) => applicationIds.includes(String(r.app._id)));
  const header = ["Name", "Branch", "Grad year", "CGPA (confirmed)", "Match %", "Bucket", "Verified skills", "Email"];
  const lines = rows.map(({ dm, ctx, user }) => [user?.name, user?.branch, user?.gradYear, user?.academicConfirmedAt ? user.cgpa : "", dm.match.score, dm.match.bucket, verifiedCount(ctx), emailOf(user) ?? ""].map(csvCell).join(","));
  res.type("text/csv").setHeader("Content-Disposition", 'attachment; filename="shortlist.csv"');
  res.send([header.map(csvCell).join(","), ...lines].join("\r\n"));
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
    .object({ slots: z.array(z.object({ applicationId: z.string(), start: z.coerce.date(), end: z.coerce.date(), meetingUrl: meetingUrlSchema.optional() })).min(1).max(100) })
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

  const created: Array<{ slot: InstanceType<typeof InterviewSlot>; app: InstanceType<typeof Application> }> = [];
  for (const s of accepted) {
    const app = apps.get(s.applicationId)!;
    const earlier = await InterviewSlot.countDocuments({ applicationId: app._id }); // a reschedule has a higher sequence, so calendars update the old event
    await InterviewSlot.updateMany({ applicationId: app._id, status: "confirmed" }, { $set: { status: "cancelled" } });
    const slot = await InterviewSlot.create({ driveId: drive._id, applicationId: app._id, userId: app.userId, interviewer: drive.interviewer, meetingUrl: s.meetingUrl || drive.meetingUrl || "", sequence: earlier, start: s.start, end: s.end, createdBy: new Types.ObjectId(req.user!.id) });
    created.push({ slot, app });
    if (app.stage !== "interview_scheduled") {
      app.stage = "interview_scheduled";
      app.stageHistory.push({ stage: "interview_scheduled", at: new Date(), by: req.user!.id, note: s.start.toISOString() });
      await app.save();
    }
    await append(req.user!.id, "interview.scheduled", { applicationId: String(app._id), start: s.start.toISOString() });
  }
  // Each student gets an email with a calendar invite. Best effort: without SMTP the interviews are still saved and
  // the response says nobody was emailed (they still see the interview in their Calendar on Praman).
  let emailed = 0;
  const mailOn = emailConfigured();
  if (mailOn && created.length) {
    const users = await User.find({ _id: { $in: created.map((c) => c.app.userId) } }).lean();
    const recipients: Recipient[] = [];
    for (const c of created) {
      const to = emailOf(users.find((u) => String(u._id) === String(c.app.userId)));
      if (to) recipients.push({ studentId: c.app.userId, applicationId: c.app._id, slotId: c.slot._id, templateType: `${INTERVIEW_TEMPLATE}:${c.slot._id}`, to });
    }
    if (recipients.length) emailed = (await enqueueBatch({ driveId: drive._id, createdBy: req.user!.id, templateType: INTERVIEW_TEMPLATE, subject: cleanSubject(`Interview scheduled: ${drive.roleTitle} at ${drive.company}`), note: "", recipients })).queued;
  }
  res.status(201).json({ scheduled: accepted.length, emailed, emailConfigured: mailOn });
});

// Record or update an offer. A student counts as Placed once an officer marks the offer accepted.
drivesRouter.post("/applications/:id/offer", officer, async (req, res) => {
  const body = offerBodySchema.parse(req.body);
  const app = await Application.findById(parseObjectId(req.params.id, "Application"));
  if (!app) throw notFound("Application");
  if (!["interview_scheduled", "offered"].includes(app.stage)) throw new AppError(409, "invalid_stage", "An offer can be recorded once an interview is scheduled");
  app.stage = "offered";
  app.set("offer", { ctc: body.ctcLpa, status: body.status });
  app.stageHistory.push({ stage: "offered", at: new Date(), by: req.user!.id, note: `${body.status}: ${body.ctcLpa} LPA` });
  await app.save();
  await append(req.user!.id, "offer.recorded", { applicationId: String(app._id), ctcLpa: body.ctcLpa, status: body.status });
  res.json({ ok: true, offer: { ctcLpa: body.ctcLpa, status: body.status } });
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
    interviews: slots.map((s) => ({ id: s._id, start: s.start, end: s.end, interviewer: s.interviewer, meetingUrl: s.meetingUrl ?? "", company: d.get(String(s.driveId))?.company, roleTitle: d.get(String(s.driveId))?.roleTitle, driveId: s.driveId })),
  });
});

/** The student's own confirmed slots as a calendar file. `id` limits it to one interview; otherwise all upcoming ones. */
async function myCalendar(userId: string, slotId?: string) {
  const uid = new Types.ObjectId(userId);
  const slots = await InterviewSlot.find({ userId: uid, status: "confirmed", ...(slotId ? { _id: parseObjectId(slotId, "Interview") } : { end: { $gt: new Date() } }) }).sort({ start: 1 }).lean();
  if (slotId && !slots.length) throw notFound("Interview");
  const drives = await Drive.find({ _id: { $in: slots.map((s) => s.driveId) } }).lean();
  const d = new Map(drives.map((x) => [String(x._id), x]));
  return buildIcs(slots.flatMap((s) => (d.get(String(s.driveId)) ? [slotEvent(s, d.get(String(s.driveId))!)] : [])));
}
const sendIcs = (res: import("express").Response, body: string, name: string) => {
  res.type("text/calendar; charset=utf-8").setHeader("Content-Disposition", `attachment; filename="${name}"`).setHeader("Cache-Control", "private, no-store");
  res.send(body);
};
drivesRouter.get("/me/interviews.ics", requireRole("student"), async (req, res) => sendIcs(res, await myCalendar(req.user!.id), "praman-interviews.ics"));
drivesRouter.get("/me/interviews/:id/ics", requireRole("student"), async (req, res) => sendIcs(res, await myCalendar(req.user!.id, req.params.id), "praman-interview.ics"));

export type { EligibilityResult };
