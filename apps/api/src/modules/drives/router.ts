import { Router } from "express";
import { z } from "zod";
import { Types } from "mongoose";
import { Appeal, Drive, User } from "../../db/models";
import { requireAuth } from "../../middleware/auth";
import { requireRole } from "../../middleware/rbac";
import { AppError, notFound, parseObjectId } from "../../util/errors";
import { append } from "../audit/audit";
import { activeRuleSet, getOrCreateDecision, verifiedSkillIdsByUser } from "../decisions/service";

export const drivesRouter = Router();
drivesRouter.use(requireAuth);

const dayStart = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

drivesRouter.get("/drives", requireRole("officer"), async (_req, res) => {
  res.json({ drives: await Drive.find().sort({ date: 1 }).lean() });
});

const createSchema = z.object({
  company: z.string().min(1),
  roleTitle: z.string().min(1),
  date: z.coerce.date(),
  ruleSetId: z.string().optional(),
});

drivesRouter.post("/drives", requireRole("officer"), async (req, res) => {
  const body = createSchema.parse(req.body);
  const start = dayStart(body.date);
  const end = new Date(start.getTime() + 24 * 3600 * 1000);
  const clashes = await Drive.find({ date: { $gte: start, $lt: end } }).lean();
  if (clashes.length) {
    const list = clashes.map((c) => `${c.company} (${c.roleTitle})`).join(", ");
    throw new AppError(409, "drive_clash", `Another drive is already on ${start.toISOString().slice(0, 10)}: ${list}`);
  }
  const ruleSetId = body.ruleSetId ? parseObjectId(body.ruleSetId, "Rule set") : (await activeRuleSet())._id;
  const drive = await Drive.create({ company: body.company, roleTitle: body.roleTitle, date: body.date, ruleSetId });
  await append(req.user!.id, "drive.created", { driveId: String(drive._id), company: body.company });
  res.status(201).json({ drive });
});

// Student: eligibility + exact failed rules + rule version per drive
drivesRouter.get("/me/drives", requireRole("student"), async (req, res) => {
  const uid = new Types.ObjectId(req.user!.id);
  const student = await User.findById(uid);
  if (!student) throw notFound("User");
  const verified = (await verifiedSkillIdsByUser([uid])).get(String(uid)) ?? [];
  const drives = await Drive.find().sort({ date: 1 });
  const out = [];
  for (const drive of drives) {
    const d = await getOrCreateDecision(student, verified, drive, req.user!.id);
    const appeal = await Appeal.findOne({ decisionId: d._id }).sort({ createdAt: -1 }).lean();
    out.push({
      drive: { id: drive._id, company: drive.company, roleTitle: drive.roleTitle, date: drive.date },
      decision: {
        id: d._id,
        eligible: d.eligible,
        ruleVersion: d.ruleVersion,
        reasons: d.reasons,
        overrideReason: d.overrideReason ?? null,
      },
      appeal: appeal ? { id: appeal._id, status: appeal.status, officerNote: appeal.officerNote } : null,
    });
  }
  res.json({ drives: out });
});

// Calendar export (.ics): works with any calendar app, no OAuth needed.
const icsText = (t: string) =>
  t
    .replace(/\\/g, "\\\\")
    .replace(/[,;]/g, (m) => `\\${m}`)
    .replace(/\n/g, "\\n");

drivesRouter.get("/drives/:id/calendar.ics", async (req, res) => {
  const drive = await Drive.findById(parseObjectId(req.params.id, "Drive")).lean();
  if (!drive) throw notFound("Drive");
  const ymd = (d: Date) => d.toISOString().slice(0, 10).replace(/-/g, "");
  const next = new Date(drive.date.getTime() + 24 * 3600 * 1000);
  const body = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Praman//Placement drives//EN",
    "BEGIN:VEVENT",
    `UID:${drive._id}@praman`,
    `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, "").slice(0, 15)}Z`,
    `DTSTART;VALUE=DATE:${ymd(drive.date)}`,
    `DTEND;VALUE=DATE:${ymd(next)}`,
    `SUMMARY:${icsText(`${drive.company} placement drive`)}`,
    `DESCRIPTION:${icsText(`Role: ${drive.roleTitle}`)}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
  res.setHeader("Content-Type", "text/calendar; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="drive.ics"');
  res.send(body);
});
