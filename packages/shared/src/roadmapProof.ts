import { sameSkill } from "./skills";

/**
 * Whether a repository can back a roadmap milestone's skill. The server has already re-fetched the repo from GitHub;
 * this is the deterministic rule applied to what it found. A student ticking a box, or a model's say-so, never counts.
 */
export function milestoneProofRule(
  milestone: { skill: string },
  repo: { fork: boolean; ownerIsStudent: boolean; detectedSkills: string[] },
): { ok: boolean; reason: string } {
  if (!repo.ownerIsStudent) return { ok: false, reason: "That repository is not on your connected GitHub account." };
  if (repo.fork) return { ok: false, reason: "That repository is a fork. Only repositories you created count." };
  if (!repo.detectedSkills.some((s) => sameSkill(s, milestone.skill))) return { ok: false, reason: `We could not find ${milestone.skill} in that repository's dependencies or languages.` };
  return { ok: true, reason: `The repository uses ${milestone.skill}.` };
}

/** Milestone order: skills that open drives need first, then the mock interview's weak topics, then the rest as they were. Every input appears once. */
export function prioritiseMilestones(driveGaps: string[], weakTopics: string[], existing: string[]): string[] {
  const out: string[] = [];
  const take = (wanted: string[]) => {
    for (const w of wanted) {
      const hit = existing.find((e) => sameSkill(e, w) && !out.includes(e));
      if (hit) out.push(hit);
    }
  };
  take(driveGaps);
  take(weakTopics);
  for (const e of existing) if (!out.includes(e)) out.push(e);
  return out;
}
