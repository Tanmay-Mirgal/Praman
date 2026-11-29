import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";

export type Difficulty = "beginner" | "intermediate" | "advanced";
export type LengthKey = "short" | "standard" | "extended";

export interface MockConfig {
  role: string;
  difficulty: Difficulty;
  persona: string;
  language: string;
  length: LengthKey;
}

export interface Persona {
  id: string;
  /** Preview picture of the photoreal interviewer, when the video avatar service is configured. */
  avatarPreview?: string | null;
  name: string;
  title: string;
  interviewType: string;
  gender: "female" | "male";
  attire: { jacket: string; shirt: string; tie: string | null };
  room: "office" | "library" | "studio";
}

export interface Meta {
  roles: string[];
  difficulties: Difficulty[];
  languages: Array<{ id: string; label: string; monaco: string; ext: string }>;
  lengths: Record<LengthKey, { label: string; aptitudeQuestions: number; aptitudeMinutes: number; codingChallenges: number; codingMinutes: number; interviewMinutes: number }>;
  personas: Persona[];
  scoring: { overall: { aptitude: number; coding: number; interview: number }; cutoffs: { aptitude: number; coding: number; interview: number; overall: number } };
  services: {
    ai: { configured: boolean; provider: string };
    codeExecution: { configured: boolean; reachable: boolean; kind: string | null };
    speech: { tts: "riva" | "browser"; asr: "riva" | "browser"; ttsSampleRate: number; asrSampleRate: number };
    realtime: { websocketPath: string };
  };
}

export type SessionState =
  | "CREATED" | "GENERATING_APTITUDE" | "APTITUDE_IN_PROGRESS" | "APTITUDE_COMPLETED" | "GENERATING_CODING_TEST" | "CODING_IN_PROGRESS"
  | "CODING_COMPLETED" | "INTERVIEW_LOBBY" | "INTERVIEW_IN_PROGRESS" | "INTERVIEW_COMPLETED" | "EVALUATING" | "COMPLETED"
  | "FAILED" | "INTERRUPTED" | "ABANDONED" | "EXPIRED";

export interface SessionView {
  id: string;
  state: SessionState;
  resumeState: string | null;
  failedFrom: string | null;
  error: string | null;
  active: boolean;
  config: MockConfig;
  persona: { id: string; name: string; title: string; interviewType: string };
  currentRound: 1 | 2 | 3 | 4 | null;
  rounds: {
    aptitude: { status: string; percent: number | null; deadlineAt: string | null; questions: number; minutes: number };
    coding: { status: string; skipped?: boolean; percent: number | null; deadlineAt: string | null; challenges: number; minutes: number };
    interview: { status: string; minutes: number; elapsedSec: number | null; endReason: string | null };
  };
  next: { kind: string; label: string } | null;
  createdAt: string;
  completedAt: string | null;
  expiresAt: string;
}

export interface Dashboard {
  active: SessionView | null;
  stats: { completed: number; averageOverall: number | null; readiness: number | null; strongest: Array<{ name: string; count: number }>; weakest: Array<{ name: string; count: number }> };
  recent: Array<{ id: string; config: MockConfig; completedAt: string; overall: number | null; readiness: number | null; rounds: { aptitude: number | null; coding: number | null; interview: number | null } | null; qualification: string | null }>;
  trend: Array<{ id: string; at: string; overall: number | null; aptitude: number | null; coding: number | null; interview: number | null }>;
}

export const GENERATING: SessionState[] = ["GENERATING_APTITUDE", "GENERATING_CODING_TEST", "EVALUATING", "INTERVIEW_COMPLETED"];

/** The session, refreshed every 1.5 s while the server is working in the background. */
export function useSession(id: string) {
  return useQuery({
    queryKey: ["aimock", "session", id],
    queryFn: async () => (await api<{ session: SessionView }>(`/aimock/sessions/${id}`)).session,
    refetchInterval: (q) => (q.state.data && GENERATING.includes(q.state.data.state) ? 1500 : false),
  });
}

export const fmtClock = (sec: number): string => {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return `${h ? `${h}:` : ""}${String(m).padStart(h ? 2 : 1, "0")}:${String(r).padStart(2, "0")}`;
};

export const ROUND_TITLES = ["Aptitude assessment", "Machine coding test", "AI face-to-face interview"];

export const pct = (n: number | null | undefined): string => (n === null || n === undefined ? "-" : `${Math.round(n)}%`);

export function errorText(e: unknown): string {
  return e instanceof Error ? e.message : "Something went wrong";
}
