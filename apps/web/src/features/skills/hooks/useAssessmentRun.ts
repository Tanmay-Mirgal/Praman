import { useCallback, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { prepareAssessment, startAssessment } from "../services/assessmentApi";
import type { AssessmentResult, AssessmentTarget, PreparedAssessment, StartedAssessment } from "../schemas/types";

export type Run =
  | { phase: "idle" }
  | { phase: "preparing"; target: AssessmentTarget }
  | { phase: "ready"; target: AssessmentTarget; paper: PreparedAssessment }
  | { phase: "running"; started: StartedAssessment }
  | { phase: "result"; result: AssessmentResult }
  | { phase: "ended"; reason: string }
  | { phase: "error"; message: string };

const msg = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");

/** One assessment at a time: write the paper, wait for the student to start, run it, show the result. */
export function useAssessmentRun() {
  const [run, setRun] = useState<Run>({ phase: "idle" });
  const qc = useQueryClient();
  const refresh = useCallback(() => {
    for (const k of ["me-profile", "assessment-bundles", "student-drives", "skill-refresh-plan"]) void qc.invalidateQueries({ queryKey: [k] });
  }, [qc]);

  const prepare = useCallback(async (target: AssessmentTarget) => {
    setRun({ phase: "preparing", target });
    try {
      setRun({ phase: "ready", target, paper: await prepareAssessment(target) });
    } catch (e) {
      setRun({ phase: "error", message: msg(e) });
    }
  }, []);
  const start = useCallback(async (id: string) => {
    try {
      setRun({ phase: "running", started: await startAssessment(id) });
    } catch (e) {
      setRun({ phase: "error", message: msg(e) });
    }
  }, []);
  return {
    run,
    prepare,
    start,
    finish: (result: AssessmentResult) => {
      setRun({ phase: "result", result });
      refresh();
    },
    ended: (reason: string) => setRun({ phase: "ended", reason }),
    fail: (message: string) => setRun({ phase: "error", message }),
    reset: () => setRun({ phase: "idle" }),
  };
}
