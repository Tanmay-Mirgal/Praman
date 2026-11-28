// Deterministic offline fallbacks, used ONLY when no model is configured (or AI_CACHE_ONLY=true) and the cache has no entry.
// They are not AI output. Anything built from them is labelled "template" in the product.
import { buildTemplateRoadmap, extractFromResume, normSkill, type RoadmapContext } from "@praman/shared";
import { APTITUDE } from "../../seed/mockBank";

export type AiTask = "jd" | "mock_questions" | "mock_grade" | "roadmap" | "resume" | "resources" | "skilltest";

export interface FixtureContext {
  /** skilltest: the skill being tested. */
  skill?: string;
  jdText?: string;
  catalogLabels?: string[];
  roleTitle?: string;
  skillLabels?: string[];
  question?: string;
  answer?: string;
  roadmapCtx?: RoadmapContext;
  resumeText?: string;
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function fixtureResponse(task: AiTask, ctx: FixtureContext): unknown {
  switch (task) {
    case "skilltest": {
      // No model: only skills the seeded bank covers (SQL) can be tested. Nothing is invented for other skills.
      const topic = normSkill(ctx.skill ?? "") === "sql" ? "sql" : null;
      const rows = topic ? APTITUDE.filter((q) => q[0] === topic) : [];
      return { questions: rows.map(([, text, options, answerIndex]) => ({ text, options, answerIndex, explanation: "" })) };
    }
    case "resources":
      // No model: nothing is invented here. The outline and the fixed curated links are added by the roadmap code.
      return { skills: [] };
    case "resume": {
      const r = extractFromResume(ctx.resumeText ?? "");
      return {
        skills: r.skills.map((x) => x.name),
        projects: r.projects.map((p) => ({ title: p.title, description: p.description, technologies: p.skills, url: p.url ?? "" })),
        achievements: r.achievements.map((a) => ({ kind: a.kind, title: a.title, description: a.description })),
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
    case "jd": {
      const text = ctx.jdText ?? "";
      const lower = text.toLowerCase();
      // A skill is "preferred" when every mention sits in a sentence with a nice-to-have cue.
      const sentences = lower.split(/(?<=[.!?\n])\s+/);
      const required: string[] = [];
      const preferred: string[] = [];
      for (const label of ctx.catalogLabels ?? []) {
        const re = new RegExp(`(^|[^a-z0-9+#])${esc(label.toLowerCase())}($|[^a-z0-9+#])`);
        const hits = sentences.filter((s) => re.test(s));
        if (!hits.length) continue;
        const soft = /\b(plus|preferred|nice to have|bonus|good to have|desirable|familiarity|advantage)\b/;
        (hits.every((s) => soft.test(s)) ? preferred : required).push(label);
      }
      return { required, preferred };
    }
    case "roadmap": {
      if (!ctx.roadmapCtx) return { summary: "", milestones: [] };
      const ms = buildTemplateRoadmap(ctx.roadmapCtx);
      return {
        summary: `Built from your saved profile for ${ctx.roadmapCtx.targetRole}: ${ms.length} milestone(s) ordered by evidence gaps.`,
        milestones: ms.map((m) => ({
          skill: m.skill,
          whyItMatters: m.whyItMatters,
          evidenceIds: m.evidenceUsed,
          taskTitle: m.task.title,
          deliverable: m.task.deliverable,
          completionCheck: m.completionCheck,
        })),
      };
    }
  }
}
