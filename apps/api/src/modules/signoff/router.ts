import "express-async-errors";
import { Router } from "express";
import { z } from "zod";
import { SIGNOFF_NOTE_MAX, SIGNOFF_STATUSES, nextSignoff, normSkill, sameSkill } from "@praman/shared";
import { Profile, SignoffRequest, User } from "../../db/models";
import { requireAuth } from "../../middleware/auth";
import { requireRole } from "../../middleware/rbac";
import { AppError, notFound, parseObjectId } from "../../util/errors";
import { append } from "../audit/audit";
import { confirmSkill } from "../officer/confirm";

export const signoffRouter = Router();

type Doc = InstanceType<typeof SignoffRequest>;
const view = (d: Doc, extra: Record<string, unknown> = {}) => ({
  id: String(d._id),
  skill: d.skill,
  note: d.note ?? "",
  status: d.status,
  decidedByName: d.decidedByName ?? null,
  decidedAt: d.decidedAt ?? null,
  decisionNote: d.decisionNote ?? null,
  createdAt: (d as unknown as { createdAt: Date }).createdAt,
  ...extra,
});

// ---------------------------------------------------------------- student
const student = [requireAuth, requireRole("student")];

signoffRouter.post("/me/signoffs", ...student, async (req, res) => {
  const { skill, note } = z.object({ skill: z.string().trim().min(1).max(60), note: z.string().trim().max(SIGNOFF_NOTE_MAX).optional() }).parse(req.body);
  const profile = await Profile.findOne({ userId: req.user!.id });
  const listed = profile?.skills.find((s) => sameSkill(s.name, skill));
  if (!listed) throw new AppError(404, "not_found", "Add that skill to your profile first");
  if (profile!.confirmations.some((c) => sameSkill(c.skill ?? "", skill))) throw new AppError(409, "already_confirmed", "An officer has already signed off this skill");
  try {
    const d = await SignoffRequest.create({ studentId: req.user!.id, skill: listed.name, skillKey: normSkill(listed.name), note: note ?? "" });
    await append(req.user!.id, "signoff.requested", { skill: listed.name }, `skill:${normSkill(listed.name)}`);
    res.status(201).json({ signoff: view(d) });
  } catch (e) {
    if ((e as { code?: number }).code === 11000) throw new AppError(409, "already_pending", "You already asked for a sign-off on this skill");
    throw e;
  }
});

signoffRouter.get("/me/signoffs", ...student, async (req, res) => {
  const rows = await SignoffRequest.find({ studentId: req.user!.id }).sort({ createdAt: -1 }).limit(100);
  res.json({ signoffs: rows.map((d) => view(d)) });
});

signoffRouter.delete("/me/signoffs/:id", ...student, async (req, res) => {
  const d = await SignoffRequest.findOne({ _id: parseObjectId(req.params.id, "Sign-off request"), studentId: req.user!.id });
  if (!d) throw notFound("Sign-off request");
  const claimed = await SignoffRequest.findOneAndUpdate({ _id: d._id, status: "pending" }, { status: nextSignoff("pending", "withdraw") }, { new: true });
  if (!claimed) throw new AppError(409, "already_decided", `This request is already ${d.status}`);
  await append(req.user!.id, "signoff.withdrawn", { skill: d.skill }, `skill:${normSkill(d.skill)}`);
  res.json({ signoff: view(claimed) });
});

// ---------------------------------------------------------------- officer
const officer = [requireAuth, requireRole("officer")];

signoffRouter.get("/officer/signoffs", ...officer, async (req, res) => {
  const status = z.enum(SIGNOFF_STATUSES).optional().parse(req.query.status);
  const rows = await SignoffRequest.find(status ? { status } : {}).sort({ createdAt: status === "pending" ? 1 : -1 }).limit(200);
  const users = await User.find({ _id: { $in: rows.map((r) => r.studentId) } }).select("name branch").lean();
  const byId = new Map(users.map((u) => [String(u._id), u]));
  res.json({ signoffs: rows.map((d) => view(d, { student: { id: String(d.studentId), name: byId.get(String(d.studentId))?.name ?? "Student", branch: byId.get(String(d.studentId))?.branch ?? null } })) });
});

signoffRouter.post("/officer/signoffs/:id/decide", ...officer, async (req, res) => {
  const { decision, note } = z.object({ decision: z.enum(["approve", "decline"]), note: z.string().trim().max(SIGNOFF_NOTE_MAX).optional() }).parse(req.body);
  const d = await SignoffRequest.findById(parseObjectId(req.params.id, "Sign-off request"));
  if (!d) throw notFound("Sign-off request");
  if (d.status !== "pending") throw new AppError(409, "already_decided", `This request is already ${d.status}`);
  const status = nextSignoff("pending", decision) as "approved" | "declined";
  // Claim the request first so two officers (or a withdraw) cannot both act on it.
  const claimed = await SignoffRequest.findOneAndUpdate(
    { _id: d._id, status: "pending" },
    { status, decidedBy: req.user!.id, decidedByName: req.user!.name, decidedAt: new Date(), decisionNote: note },
    { new: true },
  );
  if (!claimed) throw new AppError(409, "already_decided", "This request was already decided or withdrawn");
  if (decision === "approve") {
    try {
      await confirmSkill(d.studentId, d.skill, { id: req.user!.id, name: req.user!.name }, note);
    } catch (e) {
      await SignoffRequest.updateOne({ _id: d._id }, { status: "pending", $unset: { decidedBy: 1, decidedByName: 1, decidedAt: 1, decisionNote: 1 } });
      throw e;
    }
  }
  await append(req.user!.id, `signoff.${status}`, { studentId: String(d.studentId), skill: d.skill }, `skill:${normSkill(d.skill)}`);
  res.json({ signoff: view(claimed) });
});
