"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { reportViolation, submitAssessment } from "../services/assessmentApi";
import type { AssessmentResult, StartedAssessment } from "../schemas/types";

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
const exitFullscreen = async () => {
  if (document.fullscreenElement) await document.exitFullscreen().catch(() => undefined);
};

/** Opens full screen on a user gesture. Resolves false when the browser refuses. */
export const enterFullscreen = async (): Promise<boolean> => {
  try {
    await document.documentElement.requestFullscreen();
    return true;
  } catch {
    return false;
  }
};

/**
 * The live assessment. Leaving full screen, switching tab or window ends the attempt at once: the browser reports it and
 * the server records it, so it cannot be resumed. Questions are labelled with their skill.
 */
export function AssessmentRunner({ t, onResult, onEnded, onError }: { t: StartedAssessment; onResult: (r: AssessmentResult) => void; onEnded: (reason: string) => void; onError: (m: string) => void }) {
  const [answers, setAnswers] = useState<Array<number | null>>(() => t.questions.map(() => null));
  const [i, setI] = useState(0);
  const [left, setLeft] = useState(() => Math.max(0, Math.round((new Date(t.expiresAt).getTime() - Date.now()) / 1000)));
  const [submitting, setSubmitting] = useState(false);
  const live = useRef(true);
  const answersRef = useRef(answers);
  answersRef.current = answers;

  const end = useCallback(
    (reason: string) => {
      if (!live.current) return;
      live.current = false;
      void reportViolation(t.id, reason).catch(() => undefined);
      onEnded(reason);
    },
    [t.id, onEnded],
  );
  const submit = useCallback(async () => {
    if (!live.current) return;
    live.current = false;
    setSubmitting(true);
    try {
      const r = await submitAssessment(t.id, answersRef.current);
      await exitFullscreen();
      onResult(r);
    } catch (e) {
      await exitFullscreen();
      onError(e instanceof Error ? e.message : "Could not submit");
    }
  }, [t.id, onResult, onError]);

  useEffect(() => {
    if (!document.fullscreenElement) end("fullscreen_exit");
    const onFs = () => !document.fullscreenElement && end("fullscreen_exit");
    const onVis = () => document.hidden && end("tab_hidden");
    const onBlur = () => end("window_blur");
    const stop = (e: Event) => e.preventDefault();
    document.addEventListener("fullscreenchange", onFs);
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("blur", onBlur);
    const blocked = ["copy", "cut", "paste", "contextmenu"];
    for (const ev of blocked) document.addEventListener(ev, stop);
    return () => {
      document.removeEventListener("fullscreenchange", onFs);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("blur", onBlur);
      for (const ev of blocked) document.removeEventListener(ev, stop);
    };
  }, [end]);
  useEffect(() => {
    const timer = setInterval(() => setLeft((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (left === 0) void submit();
  }, [left, submit]);

  const q = t.questions[i];
  const unanswered = answers.filter((a) => a === null).length;
  const last = i === t.questions.length - 1;
  return createPortal(
    <div className="fixed inset-0 z-[100] select-none overflow-auto bg-background" role="dialog" aria-modal="true" aria-label="Assessment">
      <div className="mx-auto flex min-h-full max-w-2xl flex-col gap-5 p-6">
        <header className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">{t.kind === "qualifier" ? "Drive qualifier" : "Stack assessment"}: {t.skills.join(", ")}</p>
            <p className="font-semibold">
              Question {i + 1} of {t.questions.length} <span className="ml-1 rounded-md bg-secondary px-2 py-0.5 text-xs font-normal">{q.skill}</span>
            </p>
          </div>
          <p className={`rounded-lg border bg-card px-3 py-1.5 font-mono text-lg ${left <= 60 ? "text-destructive" : ""}`} role="timer" aria-label="Time left">
            {mmss(left)}
          </p>
        </header>
        <p className="rounded-lg bg-secondary p-2.5 text-sm">Stay in full screen and on this tab. Leaving either ends the test straight away.</p>
        <Card className="space-y-4 p-5">
          <p className="whitespace-pre-wrap text-lg font-medium">{q.text}</p>
          {q.code && <pre className="overflow-x-auto rounded-md border bg-secondary p-3 font-mono text-sm">{q.code}</pre>}
          <ul className="space-y-2">
            {q.options.map((o, k) => (
              <li key={k}>
                <button type="button" onClick={() => setAnswers((a) => a.map((x, n) => (n === i ? k : x)))} aria-pressed={answers[i] === k} className={`w-full rounded-lg border p-3 text-left ${answers[i] === k ? "border-primary bg-primary/10" : "hover:border-foreground/40"}`}>
                  <span className="mr-2 font-semibold">{String.fromCharCode(65 + k)}.</span>
                  <span className={`whitespace-pre-wrap ${q.code ? "font-mono text-sm" : ""}`}>{o}</span>
                </button>
              </li>
            ))}
          </ul>
        </Card>
        <nav aria-label="Questions" className="flex flex-wrap gap-1.5">
          {t.questions.map((_, n) => (
            <button key={n} type="button" onClick={() => setI(n)} aria-label={`Question ${n + 1}${answers[n] === null ? ", not answered" : ", answered"}`} className={`h-8 w-8 rounded-md border text-sm ${n === i ? "border-foreground" : ""} ${answers[n] !== null ? "bg-primary/10" : "bg-card"}`}>
              {n + 1}
            </button>
          ))}
        </nav>
        <div className="mt-auto flex items-center justify-between gap-2">
          <Button variant="outline" disabled={i === 0} onClick={() => setI(i - 1)}>Previous</Button>
          {last ? (
            <Button disabled={submitting} onClick={() => void submit()}>{submitting ? "Submitting..." : unanswered ? `Submit (${unanswered} unanswered)` : "Submit"}</Button>
          ) : (
            <Button onClick={() => setI(i + 1)}>Next</Button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
