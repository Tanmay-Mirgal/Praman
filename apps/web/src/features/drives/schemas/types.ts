import type { StudentDrive } from "@/lib/api";
import type { Tier } from "@/features/skills/schemas/types";
import type { Appealable, DriveAppeal } from "@/features/appeals/schemas/types";

export type DriveTabId = "ready" | "almost" | "all";
export type Bucket = "auto_shortlisted" | "borderline" | "below_threshold";
export const BUCKET_LABEL: Record<Bucket, string> = { auto_shortlisted: "Auto-shortlisted", borderline: "Borderline", below_threshold: "Below threshold" };

export interface MatchSkillView {
  skill: string;
  tier: Tier | null;
}
export interface MatchView {
  score: number;
  bucket: Bucket;
  academics: "met" | "not_met" | "needs_confirmation";
  mustHave: MatchSkillView[];
  goodToHave: MatchSkillView[];
  missingMustHaves: string[];
  unverifiedMustHaves: string[];
  reasons: string[];
}
/** A drive as the student sees it: the legacy card and eligibility, plus the weighted match and which tab it belongs in. */
export type StudentDriveRow = StudentDrive & {
  ctcLpa: number | null;
  allowedBranches: string[];
  match: MatchView;
  tab: DriveTabId;
  qualifier: { skills: string[]; minutes: number; questions: number } | null;
  appeal: DriveAppeal | null;
  appealable: Appealable[];
};

// ---- officer side

export interface ApplicantRow {
  id: string;
  stage: string;
  appliedAt: string;
  student: { id: string; name: string; branch: string | null; gradYear: number | null; cgpa: number | null; academicsConfirmed: boolean; email: string | null; verifiedCount: number };
  match: MatchView;
  matchAtApply: { score: number; bucket: Bucket } | null;
  interview: { id: string; start: string; end: string } | null;
  offer: { ctcLpa: number; status: "offered" | "accepted" | "declined" } | null;
}
export interface ProofEvidence {
  name: string;
  evidences: Array<{ source: string; refId: string; verifiedAt: string | null; score: number | null; label: string; tier: string }>;
}
export interface Proof {
  student: { name: string; branch: string | null; gradYear: number | null; targetRole: string | null };
  academics: { confirmed: { cgpa: number | null; backlogs: number | null } | null; entered: { cgpa: number | null; backlogs: number | null } };
  match: MatchView;
  verified: ProofEvidence[];
  projectBacked: ProofEvidence[];
  claimedCount: number;
  mock: { shared: false } | { shared: true; overall: number | null; rounds: { aptitude: number | null; coding: number | null; interview: number | null } | null; completedAt: string | null };
}
export type Issue = "no_email" | "erased" | "already_notified" | "academics_unconfirmed" | "not_open";
export const BLOCKING_ISSUES: Issue[] = ["no_email", "erased", "already_notified", "not_open"];
export const ISSUE_LABEL: Record<Issue, string> = { no_email: "No email address", erased: "Student erased", already_notified: "Already emailed", academics_unconfirmed: "Academics unconfirmed", not_open: "Application closed" };
export interface PreviewRecipient {
  applicationId: string;
  studentId: string;
  name: string;
  branch: string | null;
  gradYear: number | null;
  cgpa: number | null;
  matchScore: number;
  bucket: Bucket;
  verifiedCount: number;
  email: string | null;
  issues: Issue[];
}
export interface Preview {
  recipients: PreviewRecipient[];
  email: { subject: string; text: string; html: string; from: string | null; replyTo: string | null };
  counts: { selected: number; willEmail: number; skipped: number };
  emailConfigured: boolean;
}
export interface ConfirmResult {
  shortlisted: number;
  batchId: string | null;
  queued: number;
  alreadyQueued: number;
  skipped: Array<{ applicationId: string; reason: string }>;
}
export interface EmailBatchView {
  id: string;
  createdAt: string;
  subject: string;
  progress: { total: number; queued: number; processing: number; sent: number; failed: number; done: boolean };
  failed: Array<{ jobId: string; name: string; to: string; reason: string; attempts: number }>;
}
