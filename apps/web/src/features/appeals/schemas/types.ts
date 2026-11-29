export type AppealStatus = "pending" | "accepted" | "rejected" | "withdrawn";
export const APPEAL_REASON_MIN = 10;
export const APPEAL_REASON_MAX = 1000;

/** A failed academic rule the student may appeal, with the exact message they were shown. */
export interface Appealable {
  ruleId: string;
  message: string;
}
export interface DriveAppeal {
  id: string;
  status: AppealStatus;
  ruleId: string;
  decisionNote: string | null;
}
export interface OfficerAppeal {
  id: string;
  driveId: string;
  ruleId: string;
  ruleMessage: string;
  reason: string;
  status: AppealStatus;
  decidedByName: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  createdAt: string;
  student: { id: string; name: string; branch: string | null; cgpa: number | null; backlogs: number | null };
}
