/** A student asks a placement officer to sign off a skill. Once decided or withdrawn, a request is final. */
export const SIGNOFF_STATUSES = ["pending", "approved", "declined", "withdrawn"] as const;
export type SignoffStatus = (typeof SIGNOFF_STATUSES)[number];
export type SignoffEvent = "approve" | "decline" | "withdraw";
export const SIGNOFF_NOTE_MAX = 500;

const RESULT: Record<SignoffEvent, SignoffStatus> = { approve: "approved", decline: "declined", withdraw: "withdrawn" };

export function nextSignoff(status: SignoffStatus, event: SignoffEvent): SignoffStatus {
  if (status !== "pending") throw new Error(`This request is already ${status}`);
  return RESULT[event];
}
