import { cn } from "@/lib/utils";

const LABEL: Record<string, string> = {
  IDLE: "Starting",
  GREETING: "Welcome",
  ASKING_QUESTION: "Question",
  LISTENING_OR_TYPING: "Your turn",
  EVALUATING_ANSWER: "Thinking about your answer",
  FOLLOW_UP: "Follow-up",
  NEXT_QUESTION: "Next question",
  WRAPPING_UP: "Wrapping up",
  COMPLETED: "Finished",
};

/** Where the interview is in its loop, so the student always knows whose turn it is and how far along they are. */
export function StageBadge({ stage, questionIndex, maxQuestions }: { stage: string; questionIndex: number; maxQuestions: number }) {
  const label = LABEL[stage] ?? "In progress";
  return (
    <p className={cn("mt-1 flex items-center gap-1.5 text-xs", stage === "LISTENING_OR_TYPING" ? "text-verified" : "text-white/65")}>
      <span className="font-medium">{label}</span>
      {questionIndex > 0 && stage !== "COMPLETED" && stage !== "WRAPPING_UP" && maxQuestions > 0 && <span className="text-white/45">· question {Math.min(questionIndex, maxQuestions)} of up to {maxQuestions}</span>}
    </p>
  );
}
