import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import type { AssessmentResult } from "../schemas/types";

/** Per-skill outcome first (what is now verified), then the review with explanations. */
export function AssessmentResultView({ r, onClose }: { r: AssessmentResult; onClose: () => void }) {
  return (
    <Card>
      <CardContent className="space-y-4 py-5">
        <div>
          <h2 className="text-lg font-semibold">{r.status === "passed" ? (r.passedSkills.length ? `${r.passedSkills.length} ${r.passedSkills.length === 1 ? "skill" : "skills"} verified` : "Passed") : "Not verified this time"}</h2>
          <p className="text-sm text-muted-foreground">
            Overall {r.percent}%. {r.kind === "bundle" ? "A skill is verified at 3 of 4 correct when the whole assessment scores 60% or more." : "A skill is verified at 4 of 5 correct."}
            {r.unlocked && " The drive is now open for you."}
          </p>
        </div>
        <ul className="divide-y rounded-lg border">
          {r.perSkill.map((s) => (
            <li key={s.skill} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
              <span className="font-medium">{s.skill}</span>
              <span className="text-muted-foreground">{s.correct} of {s.total} correct</span>
              <span className={s.passed ? "font-medium text-verified" : "text-muted-foreground"}>{s.passed ? "Verified" : "Not yet"}</span>
            </li>
          ))}
        </ul>
        <details className="rounded-lg border p-3 text-sm">
          <summary className="cursor-pointer font-medium">Review answers</summary>
          <ol className="mt-3 space-y-4">
            {r.review.map((q, n) => (
              <li key={n}>
                <p className="font-medium">{n + 1}. <span className="text-muted-foreground">[{q.skill}]</span> {q.text}</p>
                {q.code && <pre className="mt-1 overflow-x-auto rounded bg-secondary p-2 font-mono text-xs">{q.code}</pre>}
                <p className="mt-1 text-muted-foreground">Your answer: {q.yourAnswer === null ? "none" : q.options[q.yourAnswer]}. Correct: {q.options[q.answerIndex]}. {q.explanation}</p>
              </li>
            ))}
          </ol>
        </details>
        <Button onClick={onClose}>Done</Button>
      </CardContent>
    </Card>
  );
}
