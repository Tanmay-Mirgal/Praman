import { Router } from "express";
import { z } from "zod";
import { ApprovalItem, Jd, Skill } from "../../db/models";
import { requireAuth } from "../../middleware/auth";
import { requireRole } from "../../middleware/rbac";
import { generateJson } from "../../ai/nvidia";
import { jdPrompt } from "../../ai/prompts";
import { append } from "../audit/audit";

export const jdRouter = Router();
jdRouter.use(requireAuth, requireRole("officer"));

const bodySchema = z.object({ title: z.string().min(1).max(200), text: z.string().min(20).max(20000) });
const extractSchema = z.object({ skills: z.array(z.string()) });

// AI extracts skill labels; we drop anything not in the seeded catalog.
jdRouter.post("/", async (req, res) => {
  const { title, text } = bodySchema.parse(req.body);
  const catalog = await Skill.find().lean();
  const labels = catalog.map((s) => s.label);
  const ai = await generateJson("jd", jdPrompt(text, labels), extractSchema, { jdText: text, catalogLabels: labels });
  const known = new Map(catalog.map((s) => [s.label.toLowerCase(), s]));
  const picked = [...new Set(ai.data.skills.map((l) => known.get(l.trim().toLowerCase())).filter((s) => s !== undefined))];

  const jd = await Jd.create({ title, text, extractedSkills: picked.map((s) => s._id), status: "pending" });
  const item = await ApprovalItem.create({
    kind: "jd_skills",
    refId: jd._id,
    payload: { jdTitle: title, skills: picked.map((s) => s.label) },
  });
  await append(req.user!.id, "jd.submitted", { jdId: String(jd._id), skills: picked.length });
  res.status(201).json({ jd, approval: item, skills: picked.map((s) => s.label) });
});

jdRouter.get("/", async (_req, res) => {
  const [jds, catalog] = await Promise.all([Jd.find().sort({ createdAt: -1 }).lean(), Skill.find().lean()]);
  const label = new Map(catalog.map((s) => [String(s._id), s.label]));
  res.json({
    jds: jds.map((j) => ({ ...j, skills: j.extractedSkills.map((id) => label.get(String(id))).filter(Boolean) })),
  });
});
