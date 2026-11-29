import { normSkill } from "./skills";

/** Interview categories that speak to technical skill. Communication and behavioural scores never point at a skill. */
const TECHNICAL = ["technicalKnowledge", "conceptualUnderstanding", "projectUnderstanding", "practicalEngineering", "problemSolving"];
export const INTERVIEW_SIGNAL = { minScore: 7, minQuotes: 2 } as const;

export interface SignalCategory {
  category: string;
  /** 0-10, or null when there was too little evidence. */
  score: number | null;
  insufficientEvidence?: boolean;
  /** Quotes already checked against the transcript (unverifiable ones were dropped when the evaluation was saved). */
  evidence: Array<{ quote: string }>;
}
export interface InterviewSignal {
  skill: string;
  quotes: number;
  tier: "project_backed";
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const mentions = (text: string, skill: string): boolean => {
  const names = [...new Set([skill.toLowerCase(), normSkill(skill)])].filter((n) => n.length >= 2);
  return names.some((n) => new RegExp(`(?<![a-z0-9])${esc(n)}(?![a-z0-9+#])`, "i").test(text));
};

/**
 * Which of the student's listed skills a mock interview backs. A skill is signalled when two different transcript-verified
 * quotes from well-scored technical categories mention it. The strongest result is project-backed: a conversation never
 * verifies a skill (only a test or an officer does).
 */
export function interviewSkillSignals(categories: SignalCategory[], profileSkills: string[]): InterviewSignal[] {
  const quotes = new Map<string, string>();
  for (const c of categories) {
    if (!TECHNICAL.includes(c.category) || c.insufficientEvidence || c.score === null || c.score < INTERVIEW_SIGNAL.minScore) continue;
    for (const e of c.evidence) {
      const key = e.quote.trim().toLowerCase().replace(/\s+/g, " ");
      if (key) quotes.set(key, e.quote);
    }
  }
  const out: InterviewSignal[] = [];
  for (const skill of profileSkills) {
    const n = [...quotes.values()].filter((q) => mentions(q, skill)).length;
    if (n >= INTERVIEW_SIGNAL.minQuotes) out.push({ skill, quotes: n, tier: "project_backed" });
  }
  return out;
}
