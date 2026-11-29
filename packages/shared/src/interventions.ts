/** A training session needs at least this many students who cannot yet prove the skill. */
export const MIN_INTERVENTION_GROUP = 2;

export interface SkillGapInput {
  skill: string;
  /** Employers' demand share minus the cohort's verified share, in points. */
  gap: number;
  /** Published drives that ask for the skill. */
  upcomingDrives: number;
  /** Ids of students who have not verified it. */
  unproven: string[];
}
export interface InterventionSuggestion {
  skill: string;
  students: string[];
  reason: string;
  priority: number;
}

/** Which skills to run a session on before the season: biggest gap weighted by how many drives need it. Rule-based; no model. */
export function recommendInterventions(gaps: SkillGapInput[], max = 5): InterventionSuggestion[] {
  return gaps
    .filter((g) => g.gap > 0 && g.unproven.length >= MIN_INTERVENTION_GROUP)
    .map((g) => ({
      skill: g.skill,
      students: g.unproven,
      priority: g.gap * g.upcomingDrives,
      reason: `${g.upcomingDrives} ${g.upcomingDrives === 1 ? "drive asks" : "drives ask"} for ${g.skill} and ${g.unproven.length} students cannot prove it yet (gap ${g.gap} points).`,
    }))
    .sort((a, b) => b.priority - a.priority || a.skill.localeCompare(b.skill))
    .slice(0, max);
}

export interface GainSnapshot {
  /** Participants who have the skill verified. */
  verifiedIds: string[];
  /** Participants' applications in the period, and how many reached shortlisted or interview. */
  applied: number;
  shortlisted: number;
}

/**
 * Before-and-after for one intervention. Lift counts participants verified after the baseline (a proof that lapsed is
 * not a negative lift). The shortlist rate change is null when either period has no applications. It shows a change, not a cause.
 */
export function measureGain(baseline: GainSnapshot, after: GainSnapshot): { verifiedLift: number; shortlistRateDelta: number | null } {
  const before = new Set(baseline.verifiedIds);
  const verifiedLift = after.verifiedIds.filter((id) => !before.has(id)).length;
  if (baseline.applied === 0 || after.applied === 0) return { verifiedLift, shortlistRateDelta: null };
  const rate = (s: GainSnapshot) => (s.shortlisted / s.applied) * 100;
  return { verifiedLift, shortlistRateDelta: Math.round(rate(after) - rate(baseline)) };
}
