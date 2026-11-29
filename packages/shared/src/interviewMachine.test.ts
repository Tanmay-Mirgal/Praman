import { describe, expect, it } from "vitest";
import {
  endAllowed,
  initialMachine,
  interviewClock,
  maxQuestionsFor,
  reduce,
  WRAP_WARNING_SEC,
  type Directive,
  type InterviewMachine,
  type InterviewStage,
  type MachineEvent,
} from "./interviewMachine";

const LIM = { plannedSec: 900, maxQuestions: 6 };
const STAGES: InterviewStage[] = ["IDLE", "GREETING", "ASKING_QUESTION", "LISTENING_OR_TYPING", "EVALUATING_ANSWER", "FOLLOW_UP", "NEXT_QUESTION", "WRAPPING_UP", "COMPLETED"];

/** Feeds events in order and returns the final machine plus every directive that was issued. */
function run(events: MachineEvent[], lim = LIM, from: InterviewMachine = initialMachine()) {
  let m = from;
  const directives: Directive[] = [];
  for (const e of events) {
    const r = reduce(m, e, lim);
    m = r.machine;
    directives.push(r.directive);
  }
  return { m, directives };
}
const answer = (quality: "strong" | "ok" | "weak" | "unclear", elapsedSec = 100): MachineEvent[] => [{ type: "STUDENT_ANSWERED" }, { type: "EVALUATED", quality, elapsedSec }];

describe("interview state machine", () => {
  it("greets once, asks question 1 and then listens", () => {
    const { m, directives } = run([{ type: "JOINED" }, { type: "AI_SPOKE" }]);
    expect(directives).toEqual(["greet", "none"]);
    expect(m).toMatchObject({ stage: "LISTENING_OR_TYPING", questionIndex: 1, followUpsOnCurrent: 0 });
  });

  it("a weak answer gets exactly one follow-up, then the next question", () => {
    const { m, directives } = run([{ type: "JOINED" }, { type: "AI_SPOKE" }, ...answer("weak"), { type: "AI_SPOKE" }, ...answer("ok")]);
    expect(directives.filter((d) => d !== "none")).toEqual(["greet", "ask_followup", "ask_next"]);
    expect(m).toMatchObject({ stage: "NEXT_QUESTION", questionIndex: 2, followUpsOnCurrent: 0 });
  });

  it("a strong answer skips the follow-up", () => {
    const { directives } = run([{ type: "JOINED" }, { type: "AI_SPOKE" }, ...answer("strong")]);
    expect(directives.at(-1)).toBe("ask_next");
  });

  it("reaching the question limit wraps up, then completes after the goodbye", () => {
    const start: InterviewMachine = { ...initialMachine(), stage: "LISTENING_OR_TYPING", questionIndex: 6, followUpsOnCurrent: 1 };
    const { m, directives } = run([...answer("ok"), { type: "AI_SPOKE" }], LIM, start);
    expect(directives).toEqual(["none", "wrap_up", "none"]);
    expect(m).toMatchObject({ stage: "COMPLETED", wrapReason: "max_questions" });
  });

  it("time wraps up from an evaluated answer and from a tick while listening", () => {
    const listening: InterviewMachine = { ...initialMachine(), stage: "LISTENING_OR_TYPING", questionIndex: 2 };
    const a = run(answer("weak", 900), LIM, listening);
    expect(a.directives.at(-1)).toBe("wrap_up");
    expect(a.m).toMatchObject({ stage: "WRAPPING_UP", wrapReason: "time" });
    const b = run([{ type: "TICK", elapsedSec: 901 }], LIM, listening);
    expect(b.directives).toEqual(["wrap_up"]);
    expect(b.m.stage).toBe("WRAPPING_UP");
  });

  it("a tick before the time is up changes nothing, and a tick while the interviewer is busy waits", () => {
    const listening: InterviewMachine = { ...initialMachine(), stage: "LISTENING_OR_TYPING", questionIndex: 2 };
    expect(run([{ type: "TICK", elapsedSec: 899 }], LIM, listening).m).toEqual(listening);
    const busy: InterviewMachine = { ...listening, stage: "EVALUATING_ANSWER" };
    expect(run([{ type: "TICK", elapsedSec: 1000 }], LIM, busy).m).toEqual(busy);
  });

  it("forces completion once the grace period after the planned time has passed", () => {
    const busy: InterviewMachine = { ...initialMachine(), stage: "EVALUATING_ANSWER", questionIndex: 2 };
    expect(run([{ type: "TICK", elapsedSec: 900 + 150 }], LIM, busy).m.stage).toBe("COMPLETED");
  });

  it("the model may only end the interview in WRAPPING_UP", () => {
    for (const stage of STAGES) expect(endAllowed({ ...initialMachine(), stage })).toBe(stage === "WRAPPING_UP");
  });

  it("the student ending completes from any stage and a second end is a no-op", () => {
    for (const stage of STAGES) {
      const once = run([{ type: "STUDENT_ENDED" }], LIM, { ...initialMachine(), stage });
      expect(once.m).toMatchObject({ stage: "COMPLETED" });
      expect(run([{ type: "STUDENT_ENDED" }], LIM, once.m).m).toEqual(once.m);
    }
  });

  it("events that make no sense for the current stage are ignored", () => {
    const idle = initialMachine();
    expect(run([{ type: "AI_SPOKE" }, { type: "STUDENT_ANSWERED" }, { type: "EVALUATED", quality: "ok", elapsedSec: 1 }], LIM, idle)).toEqual({ m: idle, directives: ["none", "none", "none"] });
    const done: InterviewMachine = { ...initialMachine(), stage: "COMPLETED" };
    expect(run([{ type: "JOINED" }, ...answer("ok")], LIM, done).m).toEqual(done);
  });

  it("a silence nudge re-asks the current question and returns to listening", () => {
    const listening: InterviewMachine = { ...initialMachine(), stage: "LISTENING_OR_TYPING", questionIndex: 2 };
    const { m, directives } = run([{ type: "NUDGED" }, { type: "AI_SPOKE" }], LIM, listening);
    expect(directives).toEqual(["nudge", "none"]);
    expect(m).toMatchObject({ stage: "LISTENING_OR_TYPING", questionIndex: 2 });
  });

  it("an interrupted turn hands the floor back to the student, except during the goodbye", () => {
    for (const stage of ["GREETING", "ASKING_QUESTION", "FOLLOW_UP", "NEXT_QUESTION", "EVALUATING_ANSWER"] as InterviewStage[]) {
      const r = reduce({ ...initialMachine(), stage }, { type: "INTERRUPTED" }, LIM);
      expect(r.machine).toMatchObject({ stage: "LISTENING_OR_TYPING" });
      expect(r.machine.questionIndex).toBeGreaterThanOrEqual(1);
      expect(r.directive).toBe("none");
    }
    for (const stage of ["IDLE", "LISTENING_OR_TYPING", "WRAPPING_UP", "COMPLETED"] as InterviewStage[]) {
      expect(reduce({ ...initialMachine(), stage }, { type: "INTERRUPTED" }, LIM).machine.stage).toBe(stage);
    }
  });

  it("rejoining repeats whatever the interviewer owed the student", () => {
    const at = (stage: InterviewStage): InterviewMachine => ({ ...initialMachine(), stage, questionIndex: 2 });
    expect(reduce(at("LISTENING_OR_TYPING"), { type: "JOINED" }, LIM).directive).toBe("resume");
    expect(reduce(at("GREETING"), { type: "JOINED" }, LIM).directive).toBe("greet");
    expect(reduce(at("FOLLOW_UP"), { type: "JOINED" }, LIM).directive).toBe("ask_followup");
    expect(reduce(at("NEXT_QUESTION"), { type: "JOINED" }, LIM).directive).toBe("ask_next");
    expect(reduce(at("WRAPPING_UP"), { type: "JOINED" }, LIM).directive).toBe("wrap_up");
    expect(reduce(at("EVALUATING_ANSWER"), { type: "JOINED" }, LIM).machine.stage).toBe("EVALUATING_ANSWER");
  });

  it("derives the question limit from the planned time", () => {
    expect(maxQuestionsFor(600)).toBe(4);
    expect(maxQuestionsFor(900)).toBe(6);
    expect(maxQuestionsFor(1500)).toBe(10);
    expect(maxQuestionsFor(60)).toBe(4);
    expect(maxQuestionsFor(7200)).toBe(10);
  });

  it("the clock warns in the last two minutes and reports when time is over", () => {
    expect(WRAP_WARNING_SEC).toBe(120);
    expect(interviewClock(1080, 1200)).toEqual({ remainingSec: 120, warn: true, over: false });
    expect(interviewClock(1079, 1200)).toMatchObject({ warn: false });
    expect(interviewClock(1200, 1200)).toEqual({ remainingSec: 0, warn: false, over: true });
    expect(interviewClock(1300, 1200).remainingSec).toBe(0);
  });
});
