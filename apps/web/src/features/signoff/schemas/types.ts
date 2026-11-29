export type SignoffStatus = "pending" | "approved" | "declined" | "withdrawn";
export const SIGNOFF_NOTE_MAX = 500;

export interface Signoff {
  id: string;
  skill: string;
  note: string;
  status: SignoffStatus;
  decidedByName: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  createdAt: string;
  student?: { id: string; name: string; branch: string | null };
}
