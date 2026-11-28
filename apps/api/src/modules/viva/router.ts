import { Router } from "express";
import { z } from "zod";
import { Types } from "mongoose";
import { VivaSession } from "../../db/models";
import { requireAuth } from "../../middleware/auth";
import { requireRole } from "../../middleware/rbac";
import { AppError, notFound, parseObjectId } from "../../util/errors";
import { decrypt } from "../../util/crypto";
import { makeOctokit } from "../github/octokit";
import { startViva, submitAnswers } from "./service";

export const vivaRouter = Router();
vivaRouter.use(requireAuth);

const startSchema = z.object({ studentSkillId: z.string() });
const answerSchema = z.object({
  answers: z.array(z.object({ questionId: z.string(), text: z.string().max(4000) })).min(1),
});

vivaRouter.post("/start", requireRole("student"), async (req, res) => {
  const { studentSkillId } = startSchema.parse(req.body);
  const enc = req.user!.ghToken;
  if (!enc) throw new AppError(400, "github_not_connected", "Reconnect GitHub to start a viva");
  const session = await startViva(makeOctokit(decrypt(enc)), req.user!.id, parseObjectId(studentSkillId, "Skill"));
  res.status(201).json({ viva: present(session.toObject()) });
});

vivaRouter.post("/:id/answer", requireRole("student"), async (req, res) => {
  const { answers } = answerSchema.parse(req.body);
  const session = await submitAnswers(req.user!.id, parseObjectId(req.params.id, "Viva"), answers);
  res.json({ viva: present(session.toObject()) });
});

vivaRouter.get("/:id", async (req, res) => {
  const session = await VivaSession.findById(parseObjectId(req.params.id, "Viva")).lean();
  if (!session) throw notFound("Viva");
  const isOwner = String(session.userId) === req.user!.id;
  if (!isOwner && !["officer", "mentor"].includes(req.user!.role)) throw notFound("Viva");
  res.json({ viva: present(session) });
});

interface SessionLike {
  _id: Types.ObjectId | unknown;
  [k: string]: unknown;
}
function present(s: SessionLike) {
  return s;
}
