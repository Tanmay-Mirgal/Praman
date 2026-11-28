import { randomUUID } from "node:crypto";
import { Types } from "mongoose";
import { z } from "zod";
import { sha256 } from "@praman/shared";
import { ApprovalItem, Evidence, Skill, StudentSkill, User, VivaSession } from "../../db/models";
import { config } from "../../config";
import { generateJson } from "../../ai/nvidia";
import { gradePrompt, questionsPrompt } from "../../ai/prompts";
import { evaluateSession, gradeSchema, validateGrade, type Grade } from "../../ai/grader";
import { append } from "../audit/audit";
import { recordFailedViva } from "../skills/stateMachine";
import { AppError, notFound } from "../../util/errors";
import type { OctokitLike } from "../github/octokit";
import { pickChunk, type Snippet } from "./chunk";

const questionsSchema = z.object({
  questions: z.array(z.object({ text: z.string().min(5), snippetIndex: z.number().int().min(0) })).length(5),
});

const ACTIVE = ["generated", "answered", "passed_pending_review", "needs_review"] as const;

export async function startViva(octokit: OctokitLike, userId: string, studentSkillId: Types.ObjectId) {
  const uid = new Types.ObjectId(userId);
  const ss = await StudentSkill.findOne({ _id: studentSkillId, userId: uid });
  if (!ss) throw notFound("Skill");
  if (ss.state !== "evidence_linked") {
    throw new AppError(409, "not_defendable", `Only evidence-linked skills can be defended (this one is ${ss.state})`);
  }

  // Resume an open session, block while one awaits review, enforce retry cooldown after failure.
  const open = await VivaSession.findOne({ studentSkillId: ss._id, status: { $in: [...ACTIVE] } }).sort({ createdAt: -1 });
  if (open) {
    if (open.status === "generated") return open;
    throw new AppError(409, "viva_in_progress", "This skill already has a viva awaiting review");
  }
  const lastFailed = await VivaSession.findOne({ studentSkillId: ss._id, status: "failed" }).sort({ createdAt: -1 });
  if (lastFailed) {
    const readyAt = new Date(lastFailed.updatedAt.getTime() + config.vivaRetryMinutes * 60_000);
    if (readyAt > new Date()) {
      throw new AppError(429, "viva_cooldown", `You can retry after ${readyAt.toISOString()}`);
    }
  }

  const evidence = await Evidence.find({ studentSkillId: ss._id }).sort({ createdAt: 1 }).lean();
  if (evidence.length === 0) throw new AppError(409, "no_evidence", "No evidence files to build questions from");

  const snippets: Snippet[] = [];
  for (const ev of evidence) {
    if (snippets.length >= 3) break;
    if (snippets.some((s) => s.filePath === ev.filePath)) continue;
    const m = /github\.com\/([^/]+)\/([^/]+)/.exec(ev.repoUrl);
    if (!m) continue;
    try {
      const { data } = await octokit.repos.getContent({ owner: m[1], repo: m[2], path: ev.filePath, ref: ev.commitSha });
      if (Array.isArray(data) || data.type !== "file" || !("content" in data)) continue;
      const text = pickChunk(Buffer.from(data.content, "base64").toString("utf8"));
      if (text) snippets.push({ filePath: ev.filePath, commitSha: ev.commitSha, text });
    } catch {
      /* skip unreadable file */
    }
  }
  if (snippets.length === 0) throw new AppError(502, "snippets_unavailable", "Could not read code from GitHub. Reconnect and retry.");

  const prompt = questionsPrompt(snippets);
  const ai = await generateJson("questions", prompt, questionsSchema, { snippetCount: snippets.length });
  const questions = ai.data.questions.map((q, i) => ({
    id: `q${i + 1}`,
    text: q.text,
    snippetIndex: Math.min(q.snippetIndex, snippets.length - 1),
  }));

  const session = await VivaSession.create({
    userId: uid,
    studentSkillId: ss._id,
    snippets,
    questions,
    status: "generated",
    graderModel: ai.model,
    promptHash: ai.promptHash,
  });
  await append(userId, "viva.started", { vivaId: String(session._id), studentSkillId: String(ss._id) });
  return session;
}

export interface AnswerInput {
  questionId: string;
  text: string;
}

export async function submitAnswers(userId: string, vivaId: Types.ObjectId, answers: AnswerInput[]) {
  const session = await VivaSession.findOne({ _id: vivaId, userId: new Types.ObjectId(userId) });
  if (!session) throw notFound("Viva");
  if (session.status !== "generated") throw new AppError(409, "already_answered", "This viva was already submitted");

  const ids = new Set(session.questions.map((q) => q.id));
  const byId = new Map(answers.map((a) => [a.questionId, a.text]));
  if (answers.some((a) => !ids.has(a.questionId)) || session.questions.some((q) => !byId.has(q.id))) {
    throw new AppError(400, "bad_answers", "Provide an answer for each of the 5 questions");
  }
  session.set(
    "answers",
    session.questions.map((q) => ({ questionId: q.id, text: byId.get(q.id) ?? "" })),
  );
  session.status = "answered";
  await session.save();

  // Grade each question independently (AI call 2 per question).
  const grades: Grade[] = [];
  const hashes: string[] = [];
  let model = session.graderModel ?? config.nvidiaModel;
  for (const q of session.questions) {
    const snippet = session.snippets[q.snippetIndex ?? 0];
    const answer = byId.get(q.id) ?? "";
    const prompt = gradePrompt(snippet.text ?? "", q.text ?? "", answer);
    const ai = await generateJson("grade", prompt, gradeSchema, { snippetText: snippet.text ?? "", answer });
    hashes.push(ai.promptHash);
    model = ai.model;
    grades.push(validateGrade(q.id ?? "", ai.data, snippet.text ?? ""));
  }

  const { outcome, total } = evaluateSession(grades);
  session.set("grades", grades);
  session.status = outcome;
  session.graderModel = model;
  session.promptHash = sha256(hashes.join(":"));
  await session.save();

  const ss = await StudentSkill.findById(session.studentSkillId);
  const [user, skill] = await Promise.all([User.findById(userId), ss ? Skill.findById(ss.skillId) : null]);
  const payload = {
    studentSkillId: String(session.studentSkillId),
    vivaId: String(session._id),
    studentName: user?.name,
    skillLabel: skill?.label,
    total,
    outOf: 15,
  };

  if (outcome === "passed_pending_review") {
    await ApprovalItem.create({ kind: "viva_grade", refId: session._id, payload });
  } else if (outcome === "needs_review") {
    await ApprovalItem.create({
      kind: "low_confidence",
      refId: session._id,
      payload: { ...payload, reason: "Low-confidence or invalid-quote grade needs a human decision" },
    });
  } else {
    await recordFailedViva(session.studentSkillId); // rule 2: state is untouched
  }
  await append(userId, "viva.graded", { vivaId: String(session._id), outcome, total });
  return session;
}

export const newQuestionId = () => randomUUID();
