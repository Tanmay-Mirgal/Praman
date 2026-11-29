import { randomInt } from "node:crypto";
import { z } from "zod";
import { AppError } from "../../util/errors";
import { skillTestPrompt } from "../../ai/prompts";
import { llmJson, sanitiseUntrusted } from "../aimock/llm";

/** One multiple-choice question of an assessment paper. Answer keys stay on the server. */
export interface PaperQuestion {
  skill: string;
  text: string;
  code: string;
  options: string[];
  answerIndex: number;
  explanation: string;
}

const questionsSchema = z.object({
  questions: z
    .array(
      z.object({
        text: z.string().min(8).max(1200),
        code: z.string().max(3000).optional().default(""),
        options: z.array(z.string().min(1).max(300)).length(4),
        answerIndex: z.number().int().min(0).max(3),
        explanation: z.string().max(500).default(""),
      }),
    )
    .min(1)
    .max(20),
});

const PAPER_JSON_SCHEMA = {
  name: "assessment_paper",
  schema: {
    type: "object",
    properties: {
      questions: {
        type: "array",
        items: {
          type: "object",
          properties: {
            text: { type: "string" },
            code: { type: "string" },
            options: { type: "array", items: { type: "string" }, minItems: 4, maxItems: 4 },
            answerIndex: { type: "integer", minimum: 0, maximum: 3 },
            explanation: { type: "string" },
          },
          required: ["text", "options", "answerIndex"],
        },
      },
    },
    required: ["questions"],
  },
};

const verifySchema = z.object({ answers: z.array(z.object({ n: z.number().int(), work: z.string().optional(), answerIndex: z.number().int().min(0).max(3).nullable() })).max(30) });

function shuffled<T>(items: T[]): T[] {
  const r = [...items];
  for (let i = r.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [r[i], r[j]] = [r[j], r[i]];
  }
  return r;
}
/** Models sometimes double-escape line breaks ("\\n" as two characters). If there is no real line break, turn them back. */
const clean = (s: string) => (s.includes("\n") ? s : s.replace(/\\r\\n|\\n/g, "\n").replace(/\\t/g, "  ")).trim();

/** A second solver that never sees the key. A question whose answer it does not reproduce is dropped. */
async function agreeing(skill: string, qs: Array<Omit<PaperQuestion, "skill">>): Promise<Array<Omit<PaperQuestion, "skill">>> {
  const r = await llmJson(
    "assessment_verify",
    {
      system:
        "You are an exam solver checking technical multiple-choice questions. Solve each question independently from scratch and write your reasoning in the \"work\" field before you choose. " +
        "Check every option. If the question is ambiguous, has no correct option or more than one, set answerIndex to null. Reply with JSON only.",
      user:
        `Skill: ${sanitiseUntrusted(skill, 60)}\n` +
        qs.map((q, i) => [`Question ${i + 1}: ${sanitiseUntrusted(q.text, 600)}`, q.code ? `Code:\n${sanitiseUntrusted(q.code, 1500)}` : "", ...q.options.map((o, j) => `  ${j}) ${sanitiseUntrusted(o, 200)}`)].filter(Boolean).join("\n")).join("\n\n") +
        `\n\nReturn JSON: {"answers":[{"n":1,"work":"short working","answerIndex":0-3 or null}, ...]} with one entry per question, in order.`,
      maxTokens: 4000,
      temperature: 0.1,
    },
    verifySchema,
  );
  return qs.filter((q, i) => r.data.answers.find((a) => a.n === i + 1)?.answerIndex === q.answerIndex);
}

/**
 * Writes `perSkill` questions for one skill: asks for spares, drops duplicates and anything the blinded solver
 * disagrees with, shuffles the options, and keeps exactly `perSkill`. One retry; then it fails visibly.
 */
export async function writeSkillQuestions(skill: string, perSkill: number, attemptNo: number, avoid: string[]): Promise<PaperQuestion[]> {
  let last = "no usable questions";
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const prompt = skillTestPrompt(skill, perSkill + 3, attemptNo + attempt, avoid);
      const ai = await llmJson("assessment", { ...prompt, maxTokens: 5000, temperature: 0.5, timeoutMs: 75_000, jsonSchema: PAPER_JSON_SCHEMA }, questionsSchema);
      const seen = new Set<string>();
      const usable = ai.data.questions.filter((q) => {
        const key = `${q.text} ${q.code}`.trim().toLowerCase();
        if (seen.has(key) || new Set(q.options.map((o) => o.trim().toLowerCase())).size !== 4) return false;
        seen.add(key);
        return true;
      });
      const checked = await agreeing(skill, usable);
      if (checked.length >= perSkill) {
        return shuffled(checked)
          .slice(0, perSkill)
          .map((q) => {
            const order = shuffled([0, 1, 2, 3]);
            return { skill, text: clean(q.text), code: clean(q.code ?? ""), options: order.map((i) => clean(q.options[i])), answerIndex: order.indexOf(q.answerIndex), explanation: q.explanation };
          });
      }
      last = `only ${checked.length} of ${perSkill} questions on ${skill} passed the independent check`;
    } catch (e) {
      if (e instanceof AppError && e.code === "ai_not_configured") throw e;
      last = e instanceof Error ? e.message : "request failed";
    }
  }
  throw new AppError(502, "ai_failed", `Could not write a reliable ${skill} paper (${last}). Please try again.`);
}

/** The whole paper: one skill after another in parallel, skills in the order given. */
export async function writePaper(skills: string[], perSkill: number, attemptNo: number, avoid: Record<string, string[]> = {}): Promise<PaperQuestion[]> {
  const parts = await Promise.all(skills.map((s) => writeSkillQuestions(s, perSkill, attemptNo, avoid[s] ?? [])));
  return parts.flat();
}
