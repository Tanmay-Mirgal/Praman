import { Router } from "express";
import { z } from "zod";
import { Types } from "mongoose";
import { Campaign, Company, OutboxMessage } from "../../db/models";
import { requireAuth } from "../../middleware/auth";
import { requireRole } from "../../middleware/rbac";
import { AppError, notFound, parseObjectId } from "../../util/errors";
import { append } from "../audit/audit";
import { generateJson } from "../../ai/nvidia";
import { slotPrompt } from "../../ai/prompts";
import { ApprovalItem } from "../../db/models";
import { findClashes } from "../drives/clash";

/**
 * Bulk mailing is SIMULATED: nothing leaves the machine. The outbox shows exactly what would be sent.
 * A company's reply can be pasted in; AI only extracts proposed dates (zod-validated). The officer
 * confirms every slot in Approvals before any drive is created.
 */
export const mailRouter = Router();
mailRouter.use(requireAuth, requireRole("officer"));

const render = (tpl: string, c: { name: string; contactName?: string | null }) =>
  tpl.replace(/\{\{\s*company\s*\}\}/gi, c.name).replace(/\{\{\s*contact\s*\}\}/gi, c.contactName || "Hiring team");

mailRouter.get("/companies", async (_req, res) => {
  res.json({ companies: await Company.find().sort({ name: 1 }).lean() });
});

const campaignSchema = z.object({
  subject: z.string().min(3).max(200),
  body: z.string().min(10).max(5000),
  companyIds: z.array(z.string()).max(200).optional(),
});

mailRouter.post("/campaigns", async (req, res) => {
  const input = campaignSchema.parse(req.body);
  const filter = input.companyIds?.length ? { _id: { $in: input.companyIds.map((id) => parseObjectId(id, "Company")) } } : {};
  const companies = await Company.find(filter).lean();
  if (!companies.length) throw new AppError(400, "no_companies", "Pick at least one company");
  const campaign = await Campaign.create({
    subject: input.subject,
    body: input.body,
    companyIds: companies.map((c) => c._id),
    createdBy: req.user!.id,
  });
  await OutboxMessage.insertMany(
    companies.map((c) => ({
      campaignId: campaign._id,
      companyId: c._id,
      companyName: c.name,
      to: c.contactEmail,
      subject: render(input.subject, c),
      body: render(input.body, c),
    })),
  );
  await append(req.user!.id, "mail.campaign_created", { campaignId: String(campaign._id), recipients: companies.length, simulated: true });
  res.status(201).json({ campaign, queued: companies.length });
});

mailRouter.get("/outbox", async (_req, res) => {
  const items = await OutboxMessage.find().sort({ createdAt: -1 }).limit(300).lean();
  const sent = await OutboxMessage.countDocuments();
  const replied = await OutboxMessage.countDocuments({ status: "replied" });
  const slotsProposed = items.reduce((n, m) => n + (m.slots?.length ?? 0), 0);
  res.json({ items, stats: { sent, replied, replyRate: sent ? replied / sent : null, slotsProposed } });
});

const slotSchema = z.object({
  slots: z.array(z.object({ date: z.string().regex(/^20\d{2}-\d{2}-\d{2}$/), note: z.string().max(300).default("") })).max(10),
});

mailRouter.post("/outbox/:id/reply", async (req, res) => {
  const { text } = z.object({ text: z.string().min(3).max(4000) }).parse(req.body);
  const msg = await OutboxMessage.findById(parseObjectId(req.params.id, "Message"));
  if (!msg) throw notFound("Message");
  if (msg.status === "replied") throw new AppError(409, "already_replied", "A reply was already recorded for this message");

  const ai = await generateJson("slot_extract", slotPrompt(text), slotSchema, { replyText: text });
  const seen = new Set<string>();
  const slots = [];
  for (const s of ai.data.slots) {
    const date = new Date(`${s.date}T00:00:00Z`);
    if (Number.isNaN(date.getTime()) || seen.has(s.date)) continue; // invalid or duplicate
    seen.add(s.date);
    const { clashes, text: clashText } = await findClashes(date);
    const approval = await ApprovalItem.create({
      kind: "drive_slot",
      refId: msg._id,
      payload: {
        company: msg.companyName,
        date: s.date,
        note: s.note,
        roleTitle: "Campus hiring drive",
        clash: clashes.length ? clashText : undefined,
        messageId: String(msg._id),
      },
    });
    slots.push({ date: s.date, note: s.note, clash: clashes.length ? clashText : undefined, approvalId: approval._id as Types.ObjectId });
  }
  msg.status = "replied";
  msg.replyText = text;
  msg.repliedAt = new Date();
  msg.set("slots", slots);
  await msg.save();
  await append(req.user!.id, "mail.reply_recorded", {
    messageId: String(msg._id),
    slotsProposed: slots.length,
    model: ai.model,
    promptHash: ai.promptHash,
  });
  res.json({ message: msg, slots });
});
