import { sameSkill } from "./skills";
import type { SkillStatus } from "./types";

export interface DriveCriteria {
  minCgpa?: number | null;
  maxBacklogs?: number | null;
  requiredSkills: string[];
  preferredSkills: string[];
}

/** `cgpa`/`backlogs` are officer-confirmed records; `self*` are what the student typed. */
export interface Academics {
  cgpa?: number | null;
  backlogs?: number | null;
  selfCgpa?: number | null;
  selfBacklogs?: number | null;
}

export interface HeldSkill {
  name: string;
  status: SkillStatus;
}

export type RuleStatus = "met" | "not_met" | "needs_confirmation";
export interface EligibilityReason {
  ruleId: string;
  label: string;
  status: RuleStatus;
  message: string;
}
export interface SkillMatch {
  skill: string;
  matched: boolean;
  status: SkillStatus | null;
}
export type Verdict = "eligible" | "not_eligible" | "needs_confirmation";

export interface EligibilityResult {
  verdict: Verdict;
  reasons: EligibilityReason[];
  required: SkillMatch[];
  preferred: SkillMatch[];
  summary: string;
}

const match = (skill: string, held: HeldSkill[]): SkillMatch => {
  const h = held.find((x) => sameSkill(x.name, skill));
  return { skill, matched: Boolean(h), status: h?.status ?? null };
};

/**
 * Published rules only. Academic rules use officer-confirmed records; a missing record is
 * "needs confirmation", never a silent fail. Preferred skills are shown but never filter anyone.
 */
export function evaluateEligibility(c: DriveCriteria, academics: Academics, held: HeldSkill[]): EligibilityResult {
  const reasons: EligibilityReason[] = [];

  if (typeof c.minCgpa === "number") {
    const label = `CGPA of at least ${c.minCgpa}`;
    if (typeof academics.cgpa === "number") {
      const ok = academics.cgpa >= c.minCgpa;
      reasons.push({
        ruleId: "min_cgpa",
        label,
        status: ok ? "met" : "not_met",
        message: ok
          ? `Met: your confirmed CGPA is ${academics.cgpa}.`
          : `Not met: this drive needs a CGPA of ${c.minCgpa} and your confirmed CGPA is ${academics.cgpa}.`,
      });
    } else {
      reasons.push({
        ruleId: "min_cgpa",
        label,
        status: "needs_confirmation",
        message:
          typeof academics.selfCgpa === "number"
            ? `Needs confirmation: you entered ${academics.selfCgpa}, but your placement officer has not confirmed your CGPA yet.`
            : "Needs confirmation: no CGPA is on record. Ask your placement officer to confirm it.",
      });
    }
  }

  if (typeof c.maxBacklogs === "number") {
    const label = c.maxBacklogs === 0 ? "No active backlogs" : `At most ${c.maxBacklogs} active backlog(s)`;
    if (typeof academics.backlogs === "number") {
      const ok = academics.backlogs <= c.maxBacklogs;
      reasons.push({
        ruleId: "max_backlogs",
        label,
        status: ok ? "met" : "not_met",
        message: ok
          ? `Met: your confirmed backlog count is ${academics.backlogs}.`
          : `Not met: the limit is ${c.maxBacklogs} and your confirmed backlog count is ${academics.backlogs}.`,
      });
    } else {
      reasons.push({
        ruleId: "max_backlogs",
        label,
        status: "needs_confirmation",
        message: "Needs confirmation: your backlog count has not been confirmed by your placement officer.",
      });
    }
  }

  const required = c.requiredSkills.map((s) => match(s, held));
  const preferred = c.preferredSkills.map((s) => match(s, held));
  if (required.length) {
    const have = required.filter((r) => r.matched).length;
    const missing = required.filter((r) => !r.matched).map((r) => r.skill);
    reasons.push({
      ruleId: "required_skills",
      label: `All required skills: ${c.requiredSkills.join(", ")}`,
      status: missing.length ? "not_met" : "met",
      message: missing.length
        ? `Not met: you have ${have} of ${required.length} required skills. Missing: ${missing.join(", ")}. Add them to your profile if you have them.`
        : `Met: your profile lists all ${required.length} required skills.`,
    });
  }

  const verdict: Verdict = reasons.some((r) => r.status === "not_met")
    ? "not_eligible"
    : reasons.some((r) => r.status === "needs_confirmation")
      ? "needs_confirmation"
      : "eligible";
  const summary =
    verdict === "eligible"
      ? "You meet every published requirement."
      : verdict === "not_eligible"
        ? reasons
            .filter((r) => r.status === "not_met")
            .map((r) => r.message.replace(/^Not met: /, ""))
            .join(" ")
        : "You can apply. Your placement officer still has to confirm some of your records.";
  return { verdict, reasons, required, preferred, summary };
}
