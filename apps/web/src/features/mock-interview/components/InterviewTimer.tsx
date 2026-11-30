// Deep import on purpose: the shared package index pulls in node:crypto, which the browser bundle cannot build.
import { interviewClock } from "@praman/shared/src/interviewMachine";
import { fmtClock } from "../format";
import { cn } from "@/lib/utils";

/** Countdown to the planned end. Turns amber for the last two minutes and says so once, politely, for screen readers. */
export function InterviewTimer({ elapsed, planned, wrapping, className }: { elapsed: number; planned: number; wrapping: boolean; className?: string }) {
  const c = interviewClock(elapsed, planned);
  return (
    <div className={className ?? "text-right"}>
      <p className={cn("font-mono text-lg tabular-nums", c.warn && "text-amber-300")} role="timer" aria-label={`Time remaining ${fmtClock(c.remainingSec)}`}>
        {fmtClock(c.remainingSec)}
        <span className="text-white/45"> left</span>
      </p>
      <p className={cn("text-xs", c.warn || wrapping ? "text-amber-200" : "text-white/0")} role="status" aria-live="polite">
        {wrapping || c.over ? "Wrapping up" : c.warn ? "2 minutes left: the interviewer will start wrapping up" : " "}
      </p>
    </div>
  );
}
