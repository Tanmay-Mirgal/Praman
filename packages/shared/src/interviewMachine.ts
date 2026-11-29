/**
 * The interviewer's conversation loop as an explicit, pure state machine. The server (not the model) decides when to
 * ask a follow-up, when to move on and when the interview may end; the model only words what it is told to say.
 *
 *   IDLE -> GREETING -> LISTENING_OR_TYPING -> EVALUATING_ANSWER -> FOLLOW_UP | NEXT_QUESTION -> LISTENING_OR_TYPING ...
 *   ... -> WRAPPING_UP -> COMPLETED. ASKING_QUESTION is the interviewer re-asking the current question (silence, rejoin).
 */

export type InterviewStage = "IDLE" | "GREETING" | "ASKING_QUESTION" | "LISTENING_OR_TYPING" | "EVALUATING_ANSWER" | "FOLLOW_UP" | "NEXT_QUESTION" | "WRAPPING_UP" | "COMPLETED";
export type WrapReason = "time" | "max_questions" | "student";
export type AnswerQuality = "strong" | "ok" | "weak" | "unclear";

export interface InterviewMachine {
  stage: InterviewStage;
  questionIndex: number;
  followUpsOnCurrent: number;
  wrapReason: WrapReason | null;
}
export interface MachineLimits {
  plannedSec: number;
  maxQuestions: number;
}
export type MachineEvent =
  | { type: "JOINED" }
  | { type: "AI_SPOKE" }
  | { type: "NUDGED" }
  /** The student spoke (or typed) over the interviewer, or a reply in flight was cancelled. */
  | { type: "INTERRUPTED" }
  | { type: "STUDENT_ANSWERED" }
  | { type: "EVALUATED"; quality: AnswerQuality; elapsedSec: number }
  | { type: "TICK"; elapsedSec: number }
  | { type: "STUDENT_ENDED" };
/** What the interviewer must do next. `none` means wait for the student. */
export type Directive = "greet" | "ask_followup" | "ask_next" | "wrap_up" | "nudge" | "resume" | "none";

/** Seconds past the planned time after which the interview is closed whatever the interviewer is doing. */
export const FORCE_END_GRACE_SEC = 150;
/** The student is told this many seconds before time is up. */
export const WRAP_WARNING_SEC = 120;

export const initialMachine = (): InterviewMachine => ({ stage: "IDLE", questionIndex: 0, followUpsOnCurrent: 0, wrapReason: null });
export const maxQuestionsFor = (plannedSec: number): number => Math.min(10, Math.max(4, Math.round(plannedSec / 150)));
export const endAllowed = (m: InterviewMachine): boolean => m.stage === "WRAPPING_UP";

export function interviewClock(elapsedSec: number, plannedSec: number): { remainingSec: number; warn: boolean; over: boolean } {
  const remainingSec = Math.max(0, plannedSec - elapsedSec);
  return { remainingSec, warn: remainingSec > 0 && remainingSec <= WRAP_WARNING_SEC, over: elapsedSec >= plannedSec };
}

const stay = (machine: InterviewMachine) => ({ machine, directive: "none" as Directive });
const go = (m: InterviewMachine, patch: Partial<InterviewMachine>, directive: Directive = "none") => ({ machine: { ...m, ...patch }, directive });

export function reduce(m: InterviewMachine, e: MachineEvent, lim: MachineLimits): { machine: InterviewMachine; directive: Directive } {
  if (m.stage === "COMPLETED") return stay(m);
  switch (e.type) {
    case "STUDENT_ENDED":
      return go(m, { stage: "COMPLETED", wrapReason: "student" });
    case "TICK":
      if (e.elapsedSec >= lim.plannedSec + FORCE_END_GRACE_SEC) return go(m, { stage: "COMPLETED", wrapReason: m.wrapReason ?? "time" });
      if (m.stage === "LISTENING_OR_TYPING" && e.elapsedSec >= lim.plannedSec) return go(m, { stage: "WRAPPING_UP", wrapReason: "time" }, "wrap_up");
      return stay(m);
    case "JOINED":
      switch (m.stage) {
        case "IDLE":
        case "GREETING":
          return go(m, { stage: "GREETING" }, "greet");
        case "LISTENING_OR_TYPING":
        case "ASKING_QUESTION":
          return go(m, { stage: "ASKING_QUESTION" }, "resume");
        case "FOLLOW_UP":
          return go(m, {}, "ask_followup");
        case "NEXT_QUESTION":
          return go(m, {}, "ask_next");
        case "WRAPPING_UP":
          return go(m, {}, "wrap_up");
        default:
          return stay(m);
      }
    case "AI_SPOKE":
      if (m.stage === "GREETING") return go(m, { stage: "LISTENING_OR_TYPING", questionIndex: Math.max(1, m.questionIndex) });
      if (m.stage === "ASKING_QUESTION" || m.stage === "FOLLOW_UP" || m.stage === "NEXT_QUESTION") return go(m, { stage: "LISTENING_OR_TYPING" });
      if (m.stage === "WRAPPING_UP") return go(m, { stage: "COMPLETED" });
      return stay(m);
    case "INTERRUPTED":
      return ["GREETING", "ASKING_QUESTION", "FOLLOW_UP", "NEXT_QUESTION", "EVALUATING_ANSWER"].includes(m.stage) ? go(m, { stage: "LISTENING_OR_TYPING", questionIndex: Math.max(1, m.questionIndex) }) : stay(m);
    case "NUDGED":
      return m.stage === "LISTENING_OR_TYPING" ? go(m, { stage: "ASKING_QUESTION" }, "nudge") : stay(m);
    case "STUDENT_ANSWERED":
      return m.stage === "LISTENING_OR_TYPING" ? go(m, { stage: "EVALUATING_ANSWER" }) : stay(m);
    case "EVALUATED":
      if (m.stage !== "EVALUATING_ANSWER") return stay(m);
      if (e.elapsedSec >= lim.plannedSec) return go(m, { stage: "WRAPPING_UP", wrapReason: "time" }, "wrap_up");
      if (m.followUpsOnCurrent === 0 && e.quality !== "strong") return go(m, { stage: "FOLLOW_UP", followUpsOnCurrent: 1 }, "ask_followup");
      if (m.questionIndex >= lim.maxQuestions) return go(m, { stage: "WRAPPING_UP", wrapReason: "max_questions" }, "wrap_up");
      return go(m, { stage: "NEXT_QUESTION", questionIndex: m.questionIndex + 1, followUpsOnCurrent: 0 }, "ask_next");
  }
}
