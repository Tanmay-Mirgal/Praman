import type { Academics, EligibilityReason, RuleStatus } from "./eligibility";

const BRANCH_ALIASES: Record<string, string[]> = {
  cse: ["cse", "cs", "computer science", "computer science and engineering", "computer engineering", "computer science engineering"],
  it: ["it", "information technology"],
  ece: ["ece", "electronics and communication", "electronics and communication engineering", "electronics communication"],
  eee: ["eee", "electrical and electronics", "electrical and electronics engineering"],
  mech: ["me", "mech", "mechanical", "mechanical engineering"],
  civil: ["ce", "civil", "civil engineering"],
  aids: ["aids", "ai and ds", "ai and data science", "artificial intelligence and data science"],
  aiml: ["aiml", "ai and ml", "artificial intelligence and machine learning"],
  chem: ["chem", "chemical", "chemical engineering"],
};
const ALIAS = new Map<string, string>();
for (const [canon, names] of Object.entries(BRANCH_ALIASES)) for (const n of names) ALIAS.set(n, canon);

const clean = (s: string) => s.toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
/** Canonical key for a branch name ("Computer Science & Engineering" and "CSE" give the same key). */
export const normBranch = (raw: string): string => ALIAS.get(clean(raw)) ?? clean(raw);

/** A student's branch against the drive's list. An unknown branch needs confirmation: it never silently fails anyone. */
export function branchAllowed(branch: string | null | undefined, allowed: string[]): RuleStatus {
  if (!allowed.length) return "met";
  if (!branch?.trim()) return "needs_confirmation";
  const mine = normBranch(branch);
  if (allowed.some((a) => normBranch(a) === mine)) return "met";
  return ALIAS.has(clean(branch)) ? "not_met" : "needs_confirmation";
}

export interface AcademicCriteria {
  minCgpa?: number | null;
  maxBacklogs?: number | null;
  allowedBranches?: string[];
}

/** Published academic rules only, on officer-confirmed records. A missing record is "needs confirmation", never a silent fail. */
export function evaluateAcademics(c: AcademicCriteria, academics: Academics & { branch?: string | null }): { status: RuleStatus; reasons: EligibilityReason[] } {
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

  if (c.allowedBranches?.length) {
    const status = branchAllowed(academics.branch, c.allowedBranches);
    const list = c.allowedBranches.join(", ");
    reasons.push({
      ruleId: "allowed_branches",
      label: `Branch: ${list}`,
      status,
      message:
        status === "met"
          ? `Met: your branch ${academics.branch} is open for this drive.`
          : status === "not_met"
            ? `Not met: this drive is open to ${list} and your branch is ${academics.branch}.`
            : "Needs confirmation: your branch could not be matched to this drive's list. Ask your placement officer.",
    });
  }

  const status: RuleStatus = reasons.some((r) => r.status === "not_met") ? "not_met" : reasons.some((r) => r.status === "needs_confirmation") ? "needs_confirmation" : "met";
  return { status, reasons };
}
