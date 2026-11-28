import { z } from "zod";
import { hashObject } from "./hash";

// ---- Rule definition (pure, no AI) ----

export const ruleSchema = z.discriminatedUnion("type", [
  z.object({ id: z.string().min(1), type: z.literal("min_cgpa"), value: z.number().min(0).max(10), label: z.string() }),
  z.object({ id: z.string().min(1), type: z.literal("max_backlogs"), value: z.number().int().min(0), label: z.string() }),
  z.object({
    id: z.string().min(1),
    type: z.literal("required_verified_skills"),
    skills: z.array(z.string()).min(1),
    minCount: z.number().int().min(1),
    label: z.string(),
  }),
]);
export type Rule = z.infer<typeof ruleSchema>;

export const ruleSetDefinitionSchema = z
  .object({ rules: z.array(ruleSchema).min(1) })
  .refine((d) => new Set(d.rules.map((r) => r.id)).size === d.rules.length, {
    message: "Rule ids must be unique",
  });
export type RuleSetDefinition = z.infer<typeof ruleSetDefinitionSchema>;

export interface EvalUser {
  cgpa?: number | null;
  backlogs?: number | null;
}

export interface RuleReason {
  ruleId: string;
  message: string;
  passed: boolean;
}

export interface EvalResult {
  eligible: boolean;
  reasons: RuleReason[];
}

export function evaluate(
  user: EvalUser,
  verifiedSkillIds: string[],
  ruleSet: RuleSetDefinition,
): EvalResult {
  const verified = new Set(verifiedSkillIds);
  const reasons: RuleReason[] = ruleSet.rules.map((rule): RuleReason => {
    switch (rule.type) {
      case "min_cgpa": {
        const cgpa = user.cgpa;
        const passed = typeof cgpa === "number" && cgpa >= rule.value;
        return {
          ruleId: rule.id,
          passed,
          message: passed
            ? `Met: ${rule.label} (your CGPA is ${cgpa})`
            : typeof cgpa === "number"
              ? `Not met: ${rule.label}. Your CGPA is ${cgpa}.`
              : `Not met: ${rule.label}. No CGPA is on record.`,
        };
      }
      case "max_backlogs": {
        const backlogs = user.backlogs ?? 0;
        const passed = backlogs <= rule.value;
        return {
          ruleId: rule.id,
          passed,
          message: passed
            ? `Met: ${rule.label} (you have ${backlogs})`
            : `Not met: ${rule.label}. You have ${backlogs} active backlog(s); the limit is ${rule.value}.`,
        };
      }
      case "required_verified_skills": {
        const have = rule.skills.filter((s) => verified.has(s)).length;
        const passed = have >= rule.minCount;
        return {
          ruleId: rule.id,
          passed,
          message: passed
            ? `Met: ${rule.label} (you have ${have} verified)`
            : `Not met: ${rule.label}. You have ${have} verified, need ${rule.minCount}.`,
        };
      }
    }
  });
  return { eligible: reasons.every((r) => r.passed), reasons };
}

// ---- Decision input snapshot (what a decision is replayed from) ----

export interface InputSnapshot {
  cgpa: number | null;
  backlogs: number | null;
  verifiedSkillIds: string[];
}

export function buildSnapshot(user: EvalUser, verifiedSkillIds: string[]): InputSnapshot {
  return {
    cgpa: user.cgpa ?? null,
    backlogs: user.backlogs ?? null,
    verifiedSkillIds: [...new Set(verifiedSkillIds)].sort(),
  };
}

export const hashSnapshot = (s: InputSnapshot): string => hashObject(s);

/** Re-evaluate a stored snapshot against a stored rule set definition. */
export function replay(snapshot: InputSnapshot, ruleSet: RuleSetDefinition): EvalResult {
  return evaluate(snapshot, snapshot.verifiedSkillIds, ruleSet);
}
