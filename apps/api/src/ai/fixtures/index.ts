// Deterministic demo fallbacks used ONLY when AI_CACHE_ONLY=true and the LlmCache has no entry.
// They keep the demo working if NVIDIA is down. They are not AI output and drive no logic
// beyond what a real model response would.

export type AiTask = "questions" | "grade" | "jd";

export interface FixtureContext {
  snippetCount?: number;
  snippetText?: string;
  answer?: string;
  jdText?: string;
  catalogLabels?: string[];
}

const QUESTION_TEMPLATES = [
  "Walk through what the code in this snippet does, step by step. Why is it structured this way?",
  "Pick one function or block here and explain why it was written this way instead of an alternative.",
  "What would happen if the main input to this code were empty or invalid? Point to the relevant lines.",
  "Which part of this snippet would you change first to make it faster or safer, and why?",
  "If a teammate had to extend this code with a new feature, which lines would they touch and what could break?",
];

export function fixtureResponse(task: AiTask, ctx: FixtureContext): unknown {
  switch (task) {
    case "questions": {
      const n = Math.max(1, ctx.snippetCount ?? 1);
      return { questions: QUESTION_TEMPLATES.map((text, i) => ({ text, snippetIndex: i % n })) };
    }
    case "grade": {
      const lines = (ctx.snippetText ?? "").split("\n").map((l) => l.trim()).filter((l) => l.length > 3);
      const quote = lines[0] ?? "";
      const len = (ctx.answer ?? "").trim().length;
      const score = len >= 160 ? 3 : len >= 80 ? 2 : len >= 25 ? 1 : 0;
      return {
        score,
        quotes: quote ? [quote] : [],
        confidence: len === 0 ? 0.9 : 0.8,
        rationale: `Fixture grade based on answer detail (${len} characters).`,
      };
    }
    case "jd": {
      const text = (ctx.jdText ?? "").toLowerCase();
      const skills = (ctx.catalogLabels ?? []).filter((l) =>
        new RegExp(`(^|[^a-z0-9+#])${l.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^a-z0-9+#])`).test(text),
      );
      return { skills };
    }
  }
}
