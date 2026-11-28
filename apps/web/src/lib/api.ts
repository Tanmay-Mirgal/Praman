export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api";

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

/** All data comes from the Express API; the session cookie is httpOnly, hence credentials: include. */
export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    method: init.method ?? (init.body === undefined ? "GET" : "POST"),
    credentials: "include",
    headers: init.body === undefined ? undefined : { "Content-Type": "application/json" },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  if (!res.ok) {
    let code = "error";
    let message = `Request failed (${res.status})`;
    try {
      const j = (await res.json()) as { error?: { code: string; message: string } };
      if (j.error) {
        code = j.error.code;
        message = j.error.message;
      }
    } catch {
      /* non-JSON error */
    }
    throw new ApiError(res.status, code, message);
  }
  return (await res.json()) as T;
}

// ---- shared response shapes used by the UI ----

export type SkillState = "claimed" | "observed" | "evidence_linked" | "verified" | "expired";

export interface Me {
  user: {
    id: string;
    name: string;
    role: "student" | "officer" | "recruiter" | "mentor";
    email?: string;
    githubLogin?: string;
    githubConnected: boolean;
    consentAt?: string | null;
    consentRevokedAt?: string | null;
  };
  tenant: { id: string; name: string } | null;
}

export interface Evidence {
  id: string;
  repoUrl: string;
  filePath: string;
  commitSha: string;
  commitUrl: string;
  fileUrl: string;
}

export interface MySkill {
  id: string;
  skillId: string;
  label: string;
  category?: string;
  state: SkillState;
  source: string;
  verifiedAt?: string;
  expiresAt?: string;
  confidence?: number | null;
  confidenceFactors?: Array<{ key: string; label: string; value: number; weight: number; note: string }> | null;
  coherenceFlags?: Array<{ code: string; label: string; detail: string }>;
  evidence: Evidence[];
}

export interface Reason {
  ruleId: string;
  message: string;
  passed: boolean;
}

export interface GroupStat {
  group: string;
  n: number;
  selected: number;
  rate: number;
  impactRatio: number | null;
  flagged: boolean;
  warning?: string;
}

export interface ApprovalItem {
  _id: string;
  kind: "viva_grade" | "jd_skills" | "low_confidence" | "attestation" | "interview_questions" | "at_risk_review" | "drive_slot";
  status: "pending" | "approved" | "rejected";
  payload: Record<string, unknown>;
  skillInsight?: { confidence: number | null; flags: Array<{ label: string }> };
  note?: string;
  createdAt: string;
}
