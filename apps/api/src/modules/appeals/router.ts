import "express-async-errors";
import { Router } from "express";
import { z } from "zod";
import { Types } from "mongoose";
import { APPEAL_REASON_MAX, APPEAL_REASON_MIN, APPEALABLE_RULES, appealableRules, canAppeal, nextAppeal } from "@praman/shared";
import { Appeal, Drive, User } from "../../db/models";
import { requireAuth } from "../../middleware/auth";
import { requireRole } from "../../middleware/rbac";
import { AppError, notFound, parseObjectId } from "../../util/errors";
import { append } from "../audit/audit";
import { emailOf, evaluateFor } from "../drives/router";
import { enqueueBatch } from "../email/queue";
import { APPEAL_TEMPLATE, cleanSubject } from "../email/templates";

export const appealsRouter = Router();

type Doc = InstanceType<typeof Appeal>;
const view = (d: Doc, extra: Record<string, unknown> = {}) => ({
  id: String(d._id),
  driveId: String(d.driveId),
  ruleId: d.ruleId,
  ruleMessage: d.ruleMessage ?? "",
  reason: d.reason,
  status: d.status,
  decidedByName: d.decidedByName ?? null,
  decidedAt: d.decidedAt ?? null,
  decisionNote: d.decisionNote ?? null,
  createdAt: (d as unknown as { createdAt: Date }).createdAt,
  ...extra,
});
/** Plain text only: tags and angle brackets are removed before the reason is stored or emailed. */
const plain = z.string().transform((s) => s.replace(/<[^>]*>/g, "").replace(/[<>]/g, "").replace(/\s+/g, " ").trim());

// ---------------------------------------------------------------- student
const student = [requireAuth, requireRole("student")];

appealsRouter.post("/me/drives/:id/appeals", ...student, async (req, res) => {
  const body = z.object({ ruleId: z.enum(APPEALABLE_RULES), reason: plain.pipe(z.string().min(APPEAL_REASON_MIN).max(APPEAL_REASON_MAX)) }).safeParse(req.body);
  if (!body.success) throw new AppError(400, "validation_error", "Say why in 10 to 1000 characters, and pick an academic rule", body.error.flatten());
  const uid = new Types.ObjectId(req.user!.id);
  const drive = await Drive.findOne({ _id: parseObjectId(req.params.id, "Drive"), status: "published" });
  if (!drive) throw notFound("Drive");
  if (!canAppeal(drive, new Date())) throw new AppError(409, "deadline_passed", "This drive is closed to appeals");
  const [{ result }] = await evaluateFor(uid, [drive]);
  const rule = appealableRules(result).find((r) => r.ruleId === body.data.ruleId);
  if (!rule) throw new AppError(409, "not_appealable", "That rule is not blocking you. Only failed academic rules can be appealed.");
  try {
    const d = await Appeal.create({ driveId: drive._id, studentId: uid, ruleId: rule.ruleId, ruleMessage: rule.message, reason: body.data.reason });
    await append(req.user!.id, "appeal.filed", { appealId: String(d._id), driveId: String(drive._id), ruleId: rule.ruleId });
    res.status(201).json({ appeal: view(d) });
  } catch (e) {
    if ((e as { code?: number }).code === 11000) throw new AppError(409, "already_appealed", "You already appealed for this drive");
    throw e;
  }
});

appealsRouter.get("/me/appeals", ...student, async (req, res) => {
  const rows = await Appeal.find({ studentId: req.user!.id, active: true }).sort({ createdAt: -1 }).limit(100);
  const drives = await Drive.find({ _id: { $in: rows.map((r) => r.driveId) } }).select("company roleTitle").lean();
  const by = new Map(drives.map((d) => [String(d._id), d]));
  res.json({ appeals: rows.map((d) => view(d, { company: by.get(String(d.driveId))?.company ?? "", roleTitle: by.get(String(d.driveId))?.roleTitle ?? "" })) });
});

appealsRouter.delete("/me/appeals/:id", ...student, async (req, res) => {
  const d = await Appeal.findOne({ _id: parseObjectId(req.params.id, "Appeal"), studentId: req.user!.id });
  if (!d) throw notFound("Appeal");
  const claimed = await Appeal.findOneAndUpdate({ _id: d._id, status: "pending" }, { status: nextAppeal("pending", "withdraw"), active: false }, { new: true });
  if (!claimed) throw new AppError(409, "already_decided", `This appeal is already ${d.status}`);
  await append(req.user!.id, "appeal.withdrawn", { appealId: String(d._id), driveId: String(d.driveId) });
  res.json({ appeal: view(claimed) });
});

// ---------------------------------------------------------------- officer
const officer = [requireAuth, requireRole("officer")];

appealsRouter.get("/drives/:id/appeals", ...officer, async (req, res) => {
  const drive = await Drive.findById(parseObjectId(req.params.id, "Drive"));
  if (!drive) throw notFound("Drive");
  const rows = await Appeal.find({ driveId: drive._id, active: true }).sort({ createdAt: 1 });
  const users = await User.find({ _id: { $in: rows.map((r) => r.studentId) } }).select("name branch cgpa backlogs academicConfirmedAt").lean();
  const by = new Map(users.map((u) => [String(u._id), u]));
  res.json({
    appeals: rows.map((d) => {
      const u = by.get(String(d.studentId));
      return view(d, { student: { id: String(d.studentId), name: u?.name ?? "Student", branch: u?.branch ?? null, cgpa: u?.academicConfirmedAt ? (u.cgpa ?? null) : null, backlogs: u?.academicConfirmedAt ? (u.backlogs ?? null) : null } });
    }),
  });
});

appealsRouter.post("/appeals/:id/decide", ...officer, async (req, res) => {
  const body = z.object({ decision: z.enum(["accept", "reject"]), note: plain.pipe(z.string().max(500)).optional() }).parse(req.body);
  if (body.decision === "reject" && !body.note) throw new AppError(400, "note_required", "Tell the student why the appeal was not accepted");
  const d = await Appeal.findById(parseObjectId(req.params.id, "Appeal"));
  if (!d || !d.active) throw notFound("Appeal");
  if (d.status !== "pending") throw new AppError(409, "already_decided", `This appeal is already ${d.status}`);
  const status = nextAppeal("pending", body.decision);
  const claimed = await Appeal.findOneAndUpdate(
    { _id: d._id, status: "pending" },
    { status, decidedBy: req.user!.id, decidedByName: req.user!.name, decidedAt: new Date(), ...(body.note ? { decisionNote: body.note } : {}) },
    { new: true },
  );
  if (!claimed) throw new AppError(409, "already_decided", "This appeal was already decided or withdrawn");
  await append(req.user!.id, `appeal.${status}`, { appealId: String(d._id), studentId: String(d.studentId), driveId: String(d.driveId), ruleId: d.ruleId });
  // The student is told by email when mail is set up; the queue keeps the notice until then. A failure here never undoes the decision.
  let notified = false;
  try {
    const [drive, user] = await Promise.all([Drive.findById(d.driveId).lean(), User.findById(d.studentId).lean()]);
    const to = emailOf(user ?? undefined);
    if (drive && to) {
      const r = await enqueueBatch({ driveId: d.driveId, createdBy: req.user!.id, templateType: APPEAL_TEMPLATE, subject: cleanSubject(`Appeal ${status}: ${drive.roleTitle} at ${drive.company}`), note: body.note ?? "", recipients: [{ studentId: d.studentId, appealId: d._id, to }] });
      notified = r.queued > 0;
    }
  } catch {
    notified = false;
  }
  res.json({ appeal: view(claimed), notified });
});
