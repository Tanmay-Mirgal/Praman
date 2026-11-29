import type { InterviewScore } from "./aimock";

/** Pure presentation rules for the final report. They only rearrange measured numbers: nothing here scores anything. */

export interface RubricRow {
  key: "technicalDepth" | "problemSolving" | "communication" | "roleReadiness";
  label: string;
  /** 0-100, or null when there was not enough evidence. Never filled in with a guess. */
  score: number | null;
  summary: string;
}

const band = (n: number): string => (n >= 80 ? "Strong" : n >= 65 ? "Solid" : n >= 50 ? "Developing" : "Needs work");

/**
 * Technical Depth, Problem Solving and Communication come from the interview's evidence-checked groups; Role Readiness is
 * the overall readiness (overall pulled toward the weakest round). `text` is the assessor's own written feedback, used when present.
 */
export function interviewRubric(groups: InterviewScore["groups"] | null | undefined, readiness: number | null, text: { technical?: string; problemSolving?: string; communication?: string } = {}): RubricRow[] {
  const row = (key: RubricRow["key"], label: string, score: number | null | undefined, written?: string, missing = "Not enough evidence in the interview to score this."): RubricRow => ({
    key,
    label,
    score: score ?? null,
    summary: score === null || score === undefined ? missing : written?.trim() || band(score),
  });
  return [
    row("technicalDepth", "Technical depth", groups?.technical, text.technical),
    row("problemSolving", "Problem solving", groups?.problemSolving, text.problemSolving),
    row("communication", "Communication", groups?.communication, text.communication),
    row("roleReadiness", "Role readiness", readiness, undefined, "Not enough rounds were scored to estimate readiness."),
  ];
}

/** What to practise next: the interview's missed concepts, then weak aptitude topics, then weak coding skills. No duplicates, at most 8. */
export function nextPractice(i: { missedConcepts: string[]; aptitudeWeakTopics: string[]; codingWeakTags: string[] }): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of [...i.missedConcepts, ...i.aptitudeWeakTopics, ...i.codingWeakTags]) {
    const t = raw.trim();
    const k = t.toLowerCase();
    if (!t || seen.has(k)) continue;
    seen.add(k);
    out.push(t);
  }
  return out.slice(0, 8);
}
