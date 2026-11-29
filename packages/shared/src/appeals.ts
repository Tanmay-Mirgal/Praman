import type { EligibilityResult } from "./eligibility";

/** A student may ask an officer to make an exception for one drive, only for academic and record rules. */
export const APPEAL_STATUSES = ["pending", "accepted", "rejected", "withdrawn"] as const;
export type AppealStatus = (typeof APPEAL_STATUSES)[number];
export type AppealEvent = "accept" | "reject" | "withdraw";
export const APPEAL_REASON_MIN = 10;
export const APPEAL_REASON_MAX = 1000;
/** Skill gaps are deliberately absent: they are closed by a qualifier test, never by an exception. */
export const APPEALABLE_RULES = ["min_cgpa", "max_backlogs", "allowed_branches"] as const;

/** The failed academic rules a student can appeal, with the exact message they saw. */
export function appealableRules(result: Pick<EligibilityResult, "reasons">): Array<{ ruleId: string; message: string }> {
  return result.reasons.filter((r) => r.status === "not_met" && (APPEALABLE_RULES as readonly string[]).includes(r.ruleId)).map((r) => ({ ruleId: r.ruleId, message: r.message }));
}

export function canAppeal(drive: { status: string; deadline?: string | Date | null }, now: Date): boolean {
  if (drive.status !== "published") return false;
  return !drive.deadline || new Date(drive.deadline).getTime() >= now.getTime();
}

const RESULT: Record<AppealEvent, AppealStatus> = { accept: "accepted", reject: "rejected", withdraw: "withdrawn" };

export function nextAppeal(status: AppealStatus, event: AppealEvent): AppealStatus {
  if (status !== "pending") throw new Error(`This appeal is already ${status}`);
  return RESULT[event];
}
