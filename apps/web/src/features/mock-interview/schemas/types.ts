export type Difficulty = "beginner" | "intermediate" | "advanced";
export type LengthKey = "short" | "standard" | "extended";

export interface MockConfig {
  role: string;
  difficulty: Difficulty;
  persona: string;
  language: string;
  length: LengthKey;
  /** Overrides the interview round length; the length preset decides when absent. */
  interviewMinutes?: 15 | 20 | 25 | 30;
}

export interface Persona {
  id: string;
  /** Preview picture of the photoreal interviewer, when the video avatar service is configured. */
  avatarPreview?: string | null;
  name: string;
  title: string;
  interviewType: string;
  gender: "male" | "female";
  avatarUrl?: string;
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
  /** The student opted in to audio recording and a recording is stored. */
  hasRecording?: boolean;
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

export interface AptitudeQuestion { qid: string; order: number; statement: string; options: string[]; topic: string; category: string; difficulty: string; marks: number; expectedSeconds: number }
export interface DeckGeneration { status: "generating" | "ready" | "partial"; batchesDone: number; batchesTotal: number; target: number; loaded: number; failedBatches: number[] }
export interface AptitudeDeck {
  questions: AptitudeQuestion[];
  responses: Record<string, { selected: number | null; marked: boolean; timeSpentSec: number }>;
  /** Missing once the round has been submitted: the server then answers with `{ submitted: true }` and no deck. */
  generation?: DeckGeneration;
  submitted?: boolean;
  deadlineAt: string;
  durationSec: number;
  serverNow: string;
}

export type RunVerdict = "Accepted" | "Wrong Answer" | "Time Limit Exceeded" | "Runtime Error" | "Compilation Error" | "Memory Limit Exceeded";
export interface CodingGeneration { status: "generating" | "ready" | "partial"; challengesDone: number; challengesTotal: number }
/** The coding round as the server sends it: challenge details are loose here and typed where they are rendered. */
export interface CodingDeck<C = never> { challenges: C[]; generation: CodingGeneration; deadlineAt: string; serverNow: string; readOnly: boolean }
