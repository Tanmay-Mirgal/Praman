// In production the browser talks to /api on the same domain (next.config.mjs forwards it to the backend), so the login cookie stays first-party.
export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? (process.env.NODE_ENV === "production" ? "/api" : "http://localhost:4000/api");

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

async function parse<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let code = "error";
    let message = `Request failed (${res.status})`;
    let details: unknown;
    try {
      const j = (await res.json()) as { error?: { code: string; message: string; details?: unknown } };
      if (j.error) {
        code = j.error.code;
        message = j.error.message;
        details = j.error.details;
      }
    } catch {
      /* non-JSON error */
    }
    throw new ApiError(res.status, code, message, details);
  }
  return (await res.json()) as T;
}

/** All data comes from the Express API; the session cookie is httpOnly, hence credentials: include. */
export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    method: init.method ?? (init.body === undefined ? "GET" : "POST"),
    credentials: "include",
    headers: init.body === undefined ? undefined : { "Content-Type": "application/json" },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  return parse<T>(res);
}

/** Downloads a file from the API (CSV, calendar). `api()` only reads JSON, so this reads the body as a blob. */
export async function downloadFile(path: string, filename: string, init: { method?: string; body?: unknown } = {}): Promise<void> {
  const res = await fetch(`${API_URL}${path}`, {
    method: init.method ?? (init.body === undefined ? "GET" : "POST"),
    credentials: "include",
    headers: init.body === undefined ? undefined : { "Content-Type": "application/json" },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  if (!res.ok) await parse<never>(res);
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** Resume upload: the raw PDF bytes, not multipart. */
export async function uploadPdf<T>(path: string, file: File): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/pdf", "x-filename": encodeURIComponent(file.name) },
    body: file,
  });
  return parse<T>(res);
}

// ---- response shapes used by the UI ----

export type SkillStatus = "self_declared" | "evidence_linked" | "verified";
export const STATUS_LABEL: Record<SkillStatus, string> = {
  self_declared: "Unverified",
  evidence_linked: "In Progress",
  verified: "Verified",
};

export interface Me {
  user: {
    id: string;
    name: string;
    role: "student" | "officer";
    email?: string;
    githubLogin?: string;
    githubConnected: boolean;
    consentAt?: string | null;
    consentRevokedAt?: string | null;
    onboardingDone: boolean;
  };
  tenant: { id: string; name: string } | null;
}

export interface SkillView {
  name: string;
  category: "language" | "framework" | "database" | "tool" | "concept";
  status: SkillStatus;
  support: Array<{ type: string; label: string }>;
  /** Added with the 3-tier trust model. Older API responses omit them. */
  tier?: "claimed" | "project_backed" | "verified";
  evidences?: Array<{ source: string; refId: string; verifiedAt: string | null; score: number | null; label: string; tier: "project_backed" | "verified"; expired?: boolean }>;
  /** Proof expiry (proofs last a year). Older API responses omit it. */
  proof?: { state: "current" | "expiring" | "expired" | "untimed"; expiresAt: string | null; lastVerifiedAt: string | null };
}

export interface RepoInfo {
  fullName: string;
  url: string;
  description: string | null;
  language: string | null;
  languages: string[];
  detectedSkills: string[];
}
export interface ProjectView {
  id: string;
  title: string;
  description: string;
  contribution: string;
  skills: string[];
  link: string;
  origin: "manual" | "github";
  repo: RepoInfo | null;
}
export interface AchievementView {
  id: string;
  kind: string;
  title: string;
  organization: string;
  date: string;
  description: string;
  link: string;
  skills: string[];
}

export interface ProfileView {
  user: {
    id: string;
    name: string;
    email: string | null;
    collegeEmail: string | null;
    branch: string | null;
    gradYear: number | null;
    targetRole: string | null;
    githubLogin: string | null;
    academics: {
      entered: { cgpa: number | null; backlogs: number | null };
      confirmed: { cgpa: number | null; backlogs: number | null; at: string } | null;
    };
  };
  onboarding: { step: number; done: boolean; stepsDone: number[]; total: number; roadmapStatus: "ready" | "failed" | null };
  resume: { filename: string; size: number; uploadedAt: string; extraction: "ok" | "empty" | "failed" } | null;
  skills: SkillView[];
  readiness: { percent: number; verified: number; projectBacked?: number; total: number; next: string | null };
  projects: ProjectView[];
  achievements: AchievementView[];
}

export interface Milestone {
  id: string;
  index: number;
  skill: string;
  evidenceState: "no_evidence_yet" | "self_declared" | "has_evidence";
  whyItMatters: string;
  evidenceUsed: string[];
  task: { title: string; deliverable: string };
  completionCheck: string;
  done: boolean;
  /** Set by the server after a validated repository was submitted for this step. Older responses omit it. */
  proof?: { kind: string; repoFullName: string; at: string | null } | null;
  level: "beginner" | "deepen";
  topics: Array<{ key: string; title: string; done: boolean }>;
  resources: Array<{ title: string; url: string; kind: "docs" | "roadmap" | "course" | "video" | "practice" | "article"; provider: string; verified: boolean }>;
}
export interface RoadmapView {
  resourcesStatus: "pending" | "ready" | "partial";
  status: "ready" | "failed";
  error: string | null;
  targetRole: string;
  summary: string;
  source: "ai" | "cache" | "template";
  generatedAt: string;
  updateAvailable: boolean;
  progress: { done: number; total: number; percent: number };
  currentMilestoneId: string | null;
  milestones: Milestone[];
  mockPractice?: Array<{ sessionId: string; at: string; overall: number | null; weakTopics: string[]; nextDifficulty: string | null; items: Array<{ kind: string; text: string }> }>;
}

export interface SkillMatch {
  skill: string;
  matched: boolean;
  status: SkillStatus | null;
}
export interface Eligibility {
  verdict: "eligible" | "not_eligible" | "needs_confirmation";
  summary: string;
  reasons: Array<{ ruleId: string; label: string; status: "met" | "not_met" | "needs_confirmation"; message: string }>;
  required: SkillMatch[];
  preferred: SkillMatch[];
}
export interface DriveCard {
  id: string;
  company: string;
  roleTitle: string;
  jdText: string;
  deadline: string | null;
  status: "draft" | "published";
  requiredSkills: string[];
  preferredSkills: string[];
  minCgpa: number | null;
  maxBacklogs: number | null;
  allowedBranches?: string[];
  ctcLpa?: number | null;
  interviewMinutes: number;
  interviewer: string;
  meetingUrl?: string;
  availability: Array<{ start: string; end: string }>;
}
export interface StudentDrive extends DriveCard {
  open: boolean;
  eligibility: Eligibility;
  application: { id: string; stage: string } | null;
  interviews: Array<{ id: string; start: string; end: string; interviewer: string; meetingUrl?: string }>;
}

export interface BadgesView {
  total: number;
  badges: Array<{ skill: string; category: string; percent: number; earnedAt: string | null; attempts: number }>;
}
export interface UpcomingInterview {
  id: string;
  start: string;
  end: string;
  interviewer: string;
  meetingUrl: string;
  company: string;
  roleTitle: string;
  driveId: string;
}
