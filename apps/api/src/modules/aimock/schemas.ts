import { AIMOCK_DIFFICULTIES, APTITUDE_CATEGORIES, INTERVIEW_CATEGORIES } from "@praman/shared";

/**
 * JSON Schemas sent to NVIDIA NIM for structured output. They only steer the model: every reply is still parsed by the
 * zod schema of the same name, and a provider that rejects them is handled in llm.ts. Keep them in step with the zod
 * schemas in packages/shared (aimockStructured.test.ts checks the required keys).
 */

const str = { type: "string" };
const num = { type: "number" };

export const APTITUDE_BATCH_JSON_SCHEMA = {
  name: "aptitude_batch",
  schema: {
    type: "object",
    properties: {
      questions: {
        type: "array",
        items: {
          type: "object",
          properties: {
            statement: str,
            options: { type: "array", items: str, minItems: 4, maxItems: 4 },
            correctIndex: { type: "integer", minimum: 0, maximum: 3 },
            explanation: str,
            topic: str,
            category: { type: "string", enum: [...APTITUDE_CATEGORIES] },
            difficulty: { type: "string", enum: [...AIMOCK_DIFFICULTIES] },
            marks: { type: "integer", minimum: 1, maximum: 3 },
            expectedSeconds: { type: "integer", minimum: 15, maximum: 400 },
            calc: { type: "object", properties: { expression: str, result: num }, required: ["expression", "result"] },
          },
          required: ["statement", "options", "correctIndex", "explanation", "topic", "category", "difficulty", "expectedSeconds"],
        },
      },
    },
    required: ["questions"],
  },
};

export const INTERVIEW_EVAL_JSON_SCHEMA = {
  name: "interview_evaluation",
  schema: {
    type: "object",
    properties: {
      categories: {
        type: "array",
        items: {
          type: "object",
          properties: {
            category: { type: "string", enum: [...INTERVIEW_CATEGORIES] },
            score: { type: ["number", "null"], minimum: 0, maximum: 10 },
            insufficientEvidence: { type: "boolean" },
            summary: str,
            evidence: { type: "array", items: { type: "object", properties: { quote: str, note: str }, required: ["quote", "note"] } },
          },
          required: ["category", "score", "summary", "evidence"],
        },
      },
      questions: {
        type: "array",
        items: {
          type: "object",
          properties: {
            question: str,
            answerSummary: str,
            score: { type: ["number", "null"], minimum: 0, maximum: 10 },
            verdict: { type: "string", enum: ["strong", "adequate", "weak", "unanswered"] },
            feedback: str,
            good: str,
            missing: str,
            improvedAnswer: str,
          },
          required: ["question", "answerSummary", "score", "verdict", "feedback"],
        },
      },
      strongAnswers: { type: "array", items: str },
      weakAnswers: { type: "array", items: str },
      missedConcepts: { type: "array", items: str },
      technicalFeedback: str,
      communicationFeedback: str,
      recommendations: { type: "array", items: str },
      transcriptReliability: { type: "string", enum: ["good", "partial", "poor"] },
    },
    required: ["categories", "questions", "strongAnswers", "weakAnswers", "missedConcepts", "technicalFeedback", "communicationFeedback", "recommendations", "transcriptReliability"],
  },
};

export const ANSWER_CHECK_JSON_SCHEMA = {
  name: "answer_check",
  schema: {
    type: "object",
    properties: { quality: { type: "string", enum: ["strong", "ok", "weak", "unclear"] }, note: str },
    required: ["quality", "note"],
  },
};
