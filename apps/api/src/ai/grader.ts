import { z } from "zod";

export const gradeSchema = z.object({
  score: z.number().int().min(0).max(3),
  quotes: z.array(z.string()),
  confidence: z.number().min(0).max(1),
  rationale: z.string(),
});
export type RawGrade = z.infer<typeof gradeSchema>;

export interface Grade {
  questionId: string;
  score: number;
  quotes: string[];
  confidence: number;
  rationale: string;
  quoteValid: boolean;
}

export const PASS_TOTAL = 9;
export const LOW_CONFIDENCE = 0.4;

/**
 * Safeguard: every quote must be an exact substring of the snippet.
 * Otherwise the grade is discarded (score counts as 0) and flagged for review.
 */
export function validateGrade(questionId: string, raw: RawGrade, snippetText: string): Grade {
  const quotesOk =
    raw.quotes.every((q) => q.length > 0 && snippetText.includes(q)) &&
    // a positive score must be backed by at least one quote
    (raw.score === 0 || raw.quotes.length > 0);
  if (!quotesOk) {
    return {
      questionId,
      score: 0,
      quotes: [],
      confidence: raw.confidence,
      rationale: "Discarded: quoted text does not appear in the code. Needs human review.",
      quoteValid: false,
    };
  }
  return { questionId, ...raw, quoteValid: true };
}

export type SessionOutcome = "passed_pending_review" | "needs_review" | "failed";

/** Pass: total >= 9/15 and no low-confidence question. Invalid quote / low confidence => review. */
export function evaluateSession(grades: Grade[]): { outcome: SessionOutcome; total: number } {
  const total = grades.reduce((sum, g) => sum + (g.quoteValid ? g.score : 0), 0);
  const needsReview = grades.some((g) => !g.quoteValid || g.confidence < LOW_CONFIDENCE);
  if (needsReview) return { outcome: "needs_review", total };
  return { outcome: total >= PASS_TOTAL ? "passed_pending_review" : "failed", total };
}
