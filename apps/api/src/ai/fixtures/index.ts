// Deterministic demo fallbacks used ONLY when AI_CACHE_ONLY=true and the LlmCache has no entry.
// They keep the demo working if NVIDIA is down. They are not AI output and drive no logic
// beyond what a real model response would.

export type AiTask = "questions" | "grade" | "jd" | "mock_questions" | "mock_grade" | "slot_extract";

export interface FixtureContext {
  snippetCount?: number;
  snippetText?: string;
  answer?: string;
  jdText?: string;
  catalogLabels?: string[];
  roleTitle?: string;
  skillLabels?: string[];
  question?: string;
  replyText?: string;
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
    case "mock_questions": {
      const skills = (ctx.skillLabels?.length ? ctx.skillLabels : ["your main language"]).slice(0, 5);
      const role = ctx.roleTitle ?? "this role";
      const base = [
        (s: string) => `For a ${role}, explain a project where you used ${s}. What was your own contribution?`,
        (s: string) => `What are the most common mistakes people make with ${s}, and how do you avoid them?`,
        (s: string) => `How would you test and debug a failing feature built with ${s}?`,
        (s: string) => `Describe a trade-off you made while using ${s}. What did you give up, and why?`,
        (s: string) => `How would you explain ${s} to a new teammate in two minutes?`,
      ];
      return { questions: base.map((f, i) => ({ text: f(skills[i % skills.length]), topic: skills[i % skills.length] })) };
    }
    case "mock_grade": {
      const len = (ctx.answer ?? "").trim().length;
      const score = len >= 300 ? 5 : len >= 180 ? 4 : len >= 100 ? 3 : len >= 40 ? 2 : len > 0 ? 1 : 0;
      return {
        score,
        weakTopics: score >= 4 ? [] : [ctx.question ? ctx.question.slice(0, 40) : "depth of answer"],
        feedback: score >= 4 ? "Clear and specific answer." : "Add a concrete example and explain your reasoning step by step.",
      };
    }
    case "slot_extract": {
      const text = ctx.replyText ?? "";
      const slots: Array<{ date: string; note: string }> = [];
      const iso = text.match(/(20\d{2}-\d{2}-\d{2})/g) ?? [];
      for (const d of iso) slots.push({ date: d, note: "Date found in reply" });
      const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
      const pad = (n: number) => String(n).padStart(2, "0");
      const dmy = /(\d{1,2})(?:st|nd|rd|th)?\s+(january|february|march|april|may|june|july|august|september|october|november|december)\s*,?\s+(20\d{2})/gi;
      const mdy = /(january|february|march|april|may|june|july|august|september|october|november|december)\s+(\d{1,2})(?:st|nd|rd|th)?\s*,?\s+(20\d{2})/gi;
      for (const m of text.matchAll(dmy)) slots.push({ date: `${m[3]}-${pad(MONTHS.indexOf(m[2].toLowerCase()) + 1)}-${pad(Number(m[1]))}`, note: "Date found in reply" });
      for (const m of text.matchAll(mdy)) slots.push({ date: `${m[3]}-${pad(MONTHS.indexOf(m[1].toLowerCase()) + 1)}-${pad(Number(m[2]))}`, note: "Date found in reply" });
      return { slots };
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
