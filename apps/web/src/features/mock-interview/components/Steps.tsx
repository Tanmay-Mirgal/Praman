"use client";
import { cn } from "@/lib/utils";
import { type SessionView } from "@/features/mock-interview/schemas/types";
import { fmtClock, pct } from "@/features/mock-interview/format";

/** Where each state sends the student. Rounds are sequential; the server enforces it, this only routes. */
export function nextHref(s: Pick<SessionView, "id" | "state" | "failedFrom" | "resumeState">): string {
  const base = `/student/practice/${s.id}`;
  switch (s.state) {
    case "CREATED":
    case "GENERATING_APTITUDE":
    case "APTITUDE_IN_PROGRESS":
      return `${base}/aptitude`;
    case "APTITUDE_COMPLETED":
    case "GENERATING_CODING_TEST":
    case "CODING_IN_PROGRESS":
      return `${base}/coding`;
    case "CODING_COMPLETED":
    case "INTERVIEW_LOBBY":
    case "INTERVIEW_IN_PROGRESS":
      return `${base}/lobby`;
    case "INTERVIEW_COMPLETED":
    case "EVALUATING":
    case "COMPLETED":
      return `${base}/report`;
    default:
      return base;
  }
}

type StepState = "done" | "active" | "pending";

export function RoundSteps({ s }: { s: SessionView }) {
  const st = (status: string): StepState => (status === "done" ? "done" : status === "pending" ? "pending" : "active");
  const steps = [
    { n: 1, title: "Aptitude", state: st(s.rounds.aptitude.status), note: s.rounds.aptitude.status === "done" ? pct(s.rounds.aptitude.percent) : s.rounds.aptitude.status === "generating" ? "Preparing" : s.rounds.aptitude.status === "in_progress" ? "In progress" : `${s.rounds.aptitude.minutes} min` },
    { n: 2, title: "Coding", state: st(s.rounds.coding.status), note: s.rounds.coding.status === "done" ? "Submitted" : s.rounds.coding.status === "generating" ? "Preparing" : s.rounds.coding.status === "in_progress" ? "In progress" : `${s.rounds.coding.minutes} min` },
    { n: 3, title: "Interview", state: st(s.rounds.interview.status), note: s.rounds.interview.status === "done" ? (s.rounds.interview.elapsedSec ? fmtClock(s.rounds.interview.elapsedSec) : "Done") : s.rounds.interview.status === "in_progress" ? "In progress" : `${s.rounds.interview.minutes} min` },
    { n: 4, title: "Report", state: (s.state === "COMPLETED" ? "done" : s.state === "EVALUATING" ? "active" : "pending") as StepState, note: s.state === "COMPLETED" ? "Ready" : s.state === "EVALUATING" ? "Preparing" : "After round 3" },
  ];
  return (
    <ol className="grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label="Progress">
      {steps.map((x) => (
        <li key={x.n} aria-current={x.state === "active" ? "step" : undefined} className={cn("relative overflow-hidden rounded-xl border px-3.5 py-3 transition-colors", x.state === "done" ? "border-verified/30 bg-verified-soft" : x.state === "active" ? "border-primary/40 bg-primary-soft" : "bg-surface")}>
          <div className="flex items-center gap-2.5 text-sm font-medium">
            <span className={cn("metric flex size-5 shrink-0 items-center justify-center rounded-full text-[11px]", x.state === "done" ? "bg-verified text-white" : x.state === "active" ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground")} aria-hidden>
              {x.state === "done" ? "\u2713" : x.n}
            </span>
            {x.title}
          </div>
          <p className="metric mt-1 pl-[1.875rem] text-xs text-muted-foreground">{x.note}</p>
          <span aria-hidden className={cn("absolute inset-x-0 bottom-0 h-0.5", x.state === "done" ? "bg-verified" : x.state === "active" ? "bg-primary" : "bg-transparent")} />
        </li>
      ))}
    </ol>
  );
}
