"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type SkillStatus } from "@/lib/api";
import { BadgeMedal } from "@/components/BadgeMedal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Select } from "@/components/ui/input";
import { EmptyState } from "@/components/shared/EmptyState";
import { Loader, Loading } from "@/components/shared/Loader";
import { PageHeader } from "@/components/shared/PageHeader";
import { StatusBadge } from "@/components/shared/StatusBadge";

interface Row {
  name: string;
  category: string;
  onProfile: boolean;
  status: SkillStatus | null;
  bestPercent: number | null;
  passed: boolean;
  attempts: number;
}
interface Overview {
  passPercent: number;
  questions: number;
  minutes: number;
  skills: Row[];
  catalog: string[];
}
interface Started {
  id: string;
  skill: string;
  attemptNo: number;
  minutes: number;
  expiresAt: string;
  questions: Array<{ text: string; code: string; options: string[] }>;
}
interface Result {
  status: "passed" | "failed";
  percent: number;
  correct: number;
  total: number;
  passPercent: number;
  skill: string;
  badge: { skill: string; percent: number } | null;
  review: Array<{ text: string; code: string; options: string[]; yourAnswer: number | null; answerIndex: number; explanation: string }>;
}

type Session =
  | { phase: "loading"; skill: string }
  | { phase: "running"; skill: string; started: Started }
  | { phase: "result"; skill: string; result: Result }
  | { phase: "ended"; skill: string; reason: string }
  | { phase: "error"; skill: string; message: string };

const GROUPS = [
  ["language", "Languages"],
  ["framework", "Frameworks"],
  ["database", "Databases"],
  ["tool", "Tools"],
  ["concept", "Concepts"],
] as const;

const REASON: Record<string, string> = {
  fullscreen_exit: "You left full screen.",
  tab_hidden: "You switched to another tab.",
  window_blur: "You switched to another window.",
  other: "The test was interrupted.",
};

const msg = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");
const exitFullscreen = async () => {
  if (document.fullscreenElement) await document.exitFullscreen().catch(() => undefined);
};
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/** Full-screen layer. It is rendered into document.body so no parent can offset or clip it, and the page behind cannot scroll. */
function Overlay({ children, className }: { children: ReactNode; className: string }) {
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);
  return createPortal(<div className={`fixed inset-0 ${className}`}>{children}</div>, document.body);
}

function Code({ code }: { code: string }) {
  if (!code) return null;
  return (
    <pre className="overflow-x-auto rounded-lg bg-ink p-3 font-mono text-sm leading-relaxed text-white">
      <code>{code}</code>
    </pre>
  );
}

/**
 * The live test. It owns the full-screen rules: leaving full screen, switching tab or window ends the attempt at once.
 * The browser reports it, and the server records it, so the attempt cannot be resumed.
 */
function Runner({ t, onResult, onEnded, onError }: { t: Started; onResult: (r: Result) => void; onEnded: (reason: string) => void; onError: (m: string) => void }) {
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
      void api(`/me/skill-tests/${t.id}/violation`, { body: { reason } }).catch(() => undefined);
      onEnded(reason);
    },
    [t.id, onEnded],
  );

  const submit = useCallback(async () => {
    if (!live.current) return;
    live.current = false;
    setSubmitting(true);
    try {
      const r = await api<Result>(`/me/skill-tests/${t.id}/submit`, { body: { answers: answersRef.current } });
      await exitFullscreen();
      onResult(r);
    } catch (e) {
      await exitFullscreen();
      onError(msg(e));
    }
  }, [t.id, onResult, onError]);

  useEffect(() => {
    if (!document.fullscreenElement) end("fullscreen_exit");
    const onFs = () => {
      if (!document.fullscreenElement) end("fullscreen_exit");
    };
    const onVis = () => {
      if (document.hidden) end("tab_hidden");
    };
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
  return (
    <Overlay className="z-[100] overflow-auto bg-paper select-none">
      <div className="mx-auto flex min-h-full max-w-2xl flex-col gap-5 p-6">
        <header className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-xs uppercase tracking-wide text-claim">
              {t.skill} test · attempt {t.attemptNo}
            </p>
            <p className="font-semibold">
              Question {i + 1} of {t.questions.length}
            </p>
          </div>
          <p className={`rounded-lg border border-line bg-white px-3 py-1.5 font-mono text-lg ${left <= 60 ? "text-alarm" : ""}`} role="timer" aria-label="Time left">
            {mmss(left)}
          </p>
        </header>
        <p className="rounded-lg bg-lapse-soft p-2.5 text-sm text-lapse">Stay in full screen and on this tab. Leaving either ends the test straight away.</p>

        <Card className="space-y-4 p-5">
          <p className="whitespace-pre-wrap text-lg font-medium">{q.text}</p>
          <Code code={q.code} />
          <ul className="space-y-2">
            {q.options.map((o, k) => (
              <li key={k}>
                <button
                  type="button"
                  onClick={() => setAnswers((a) => a.map((x, n) => (n === i ? k : x)))}
                  aria-pressed={answers[i] === k}
                  className={`w-full rounded-lg border p-3 text-left ${answers[i] === k ? "border-seal bg-seal-soft" : "border-line bg-white hover:border-ink/40"}`}
                >
                  <span className="mr-2 font-semibold">{String.fromCharCode(65 + k)}.</span>
                  <span className={`whitespace-pre-wrap ${q.code ? "font-mono text-sm" : ""}`}>{o}</span>
                </button>
              </li>
            ))}
          </ul>
        </Card>

        <nav aria-label="Questions" className="flex flex-wrap gap-1.5">
          {t.questions.map((_, n) => (
            <button
              key={n}
              type="button"
              onClick={() => setI(n)}
              aria-label={`Question ${n + 1}${answers[n] === null ? ", not answered" : ", answered"}`}
              className={`h-8 w-8 rounded-md border text-sm ${n === i ? "border-ink" : "border-line"} ${answers[n] !== null ? "bg-seal-soft" : "bg-white"}`}
            >
              {n + 1}
            </button>
          ))}
        </nav>

        <div className="mt-auto flex items-center justify-between gap-2">
          <Button variant="outline" disabled={i === 0} onClick={() => setI(i - 1)}>
            Previous
          </Button>
          {last ? (
            <Button disabled={submitting} onClick={() => void submit()}>
              {submitting ? "Submitting..." : unanswered ? `Submit (${unanswered} unanswered)` : "Submit test"}
            </Button>
          ) : (
            <Button onClick={() => setI(i + 1)}>
              Next
            </Button>
          )}
        </div>
      </div>
    </Overlay>
  );
}

function ResultView({ r, onRetest, onClose }: { r: Result; onRetest: () => void; onClose: () => void }) {
  const passed = r.status === "passed";
  return (
    <div className="space-y-4">
      <Card className="flex flex-col items-center gap-3 p-8 text-center">
        <BadgeMedal locked={!passed} size={88} />
        <p className="text-5xl font-semibold leading-none">{r.percent}%</p>
        <p className="text-sm text-claim">
          {r.correct} of {r.total} correct. The pass mark is {r.passPercent}%.
        </p>
        {passed ? (
          <>
            <p className="font-medium">Badge earned: {r.skill}</p>
            <p className="max-w-md text-sm text-claim">{r.skill} is now Verified on your profile. You do not need a matching project.</p>
            <div className="flex flex-wrap justify-center gap-2">
              <Button asChild>
                <Link href="/student/badges">See my badges</Link>
              </Button>
              <Button variant="outline" onClick={onClose}>
                Back to skill tests
              </Button>
            </div>
          </>
        ) : (
          <>
            <p className="font-medium">Not passed this time.</p>
            <p className="max-w-md text-sm text-claim">Read the answers below, then retest. A retest always has new questions.</p>
            <div className="flex flex-wrap justify-center gap-2">
              <Button onClick={onRetest}>
                Retest with new questions
              </Button>
              <Button variant="outline" onClick={onClose}>
                Back to skill tests
              </Button>
            </div>
          </>
        )}
      </Card>
      <section>
        <h2 className="mb-2 text-base font-semibold">Review</h2>
        <ol className="space-y-3">
          {r.review.map((q, n) => {
            const ok = q.yourAnswer === q.answerIndex;
            return (
              <li key={n}>
                <Card className="p-4 text-sm">
                  <p className="whitespace-pre-wrap font-medium">
                    {n + 1}. {q.text} <Badge variant={ok ? "verified" : "blocked"}>{ok ? "Correct" : q.yourAnswer === null ? "Not answered" : "Wrong"}</Badge>
                  </p>
                  {q.code && (
                    <div className="mt-2">
                      <Code code={q.code} />
                    </div>
                  )}
                  <ul className="mt-2 space-y-1">
                    {q.options.map((o, k) => (
                      <li key={k} className={k === q.answerIndex ? "font-medium text-seal" : k === q.yourAnswer ? "text-alarm" : "text-claim"}>
                        {String.fromCharCode(65 + k)}. {o}
                        {k === q.answerIndex && " (correct)"}
                        {k === q.yourAnswer && k !== q.answerIndex && " (your answer)"}
                      </li>
                    ))}
                  </ul>
                  {q.explanation && <p className="mt-2 text-claim">{q.explanation}</p>}
                </Card>
              </li>
            );
          })}
        </ol>
      </section>
    </div>
  );
}

export default function SkillTestsPage() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["skill-tests"], queryFn: () => api<Overview>("/me/skill-tests") });
  const [intro, setIntro] = useState<string | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [other, setOther] = useState("");

  // The AI writes the paper while the student reads the rules, so "Start" is instant. Failures are retried when the test starts.
  const prepare = (skill: string) => void api("/me/skill-tests/prepare", { body: { skill } }).catch(() => undefined);
  const openIntro = (skill: string) => {
    setIntro(skill);
    prepare(skill);
  };

  // A link like /student/skills?skill=SQL opens that skill's rules straight away.
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current || !q.data) return;
    const want = new URLSearchParams(window.location.search).get("skill");
    if (want) {
      opened.current = true;
      openIntro(want);
    }
  }, [q.data]);

  // Called from a click handler, so the browser allows the full-screen request.
  const begin = (skill: string) => {
    setIntro(null);
    setSession({ phase: "loading", skill });
    document.documentElement
      .requestFullscreen()
      .then(async () => {
        try {
          const started = await api<Started>("/me/skill-tests/start", { body: { skill } });
          setSession({ phase: "running", skill, started });
        } catch (e) {
          await exitFullscreen();
          setSession({ phase: "error", skill, message: msg(e) });
        }
      })
      .catch(() => setSession({ phase: "error", skill, message: "The test needs full screen. Allow full screen for this site and try again." }));
  };

  const finish = () => {
    setSession(null);
    void qc.invalidateQueries();
  };

  if (!q.data) return <Loading />;
  const o = q.data;
  const inList = new Set(o.skills.map((s) => s.name.toLowerCase()));
  const rest = o.catalog.filter((c) => !inList.has(c.toLowerCase()));

  return (
    <>
      <PageHeader title="Skill tests" hint={`A short AI-written test for each skill: ${o.questions} questions, ${o.minutes} minutes. Score ${o.passPercent}% or more to verify the skill and earn a badge. This is separate from the mock interview.`} />

      {session?.phase === "result" ? (
        <ResultView r={session.result} onRetest={() => begin(session.skill)} onClose={finish} />
      ) : session?.phase === "error" ? (
        <Card className="space-y-3 p-6">
          <p className="font-medium">The test could not start.</p>
          <p className="text-sm text-alarm">{session.message}</p>
          <Button variant="outline" onClick={() => setSession(null)}>
            Back to skill tests
          </Button>
        </Card>
      ) : (
        <>
          {o.skills.length === 0 && <EmptyState compact title="Add skills to your profile first, or pick a skill below." />}
          {GROUPS.map(([key, label]) => {
            const rows = o.skills.filter((s) => s.category === key);
            if (!rows.length) return null;
            return (
              <section key={key}>
                <h2 className="mb-2 text-xs font-medium uppercase tracking-wide text-claim">{label}</h2>
                <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {rows.map((s) => (
                    <li key={s.name}>
                      <Card className="flex h-full flex-col gap-2 p-4">
                        <div className="flex items-start justify-between gap-2">
                          <p className="font-semibold">{s.name}</p>
                          {s.status ? <StatusBadge status={s.status} /> : <Badge>Not on profile</Badge>}
                        </div>
                        <p className="text-xs text-claim">
                          {s.passed ? `Badge earned · best ${s.bestPercent}%` : s.bestPercent !== null ? `Best so far ${s.bestPercent}%. Needs ${o.passPercent}%.` : "Not tested yet"}
                        </p>
                        <Button className="mt-auto" variant="outline" onClick={() => openIntro(s.name)}>
                          {s.passed ? "Take again" : s.attempts ? "Retest" : "Take test"}
                        </Button>
                      </Card>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}

          <Card className="flex flex-wrap items-end gap-2 p-4 text-sm">
            <label className="min-w-48 flex-1">
              <span className="block text-xs text-claim">Test another skill</span>
              <Select className="mt-1 h-auto w-full py-2" value={other} onChange={(e) => setOther(e.target.value)}>
                <option value="">Choose a skill</option>
                {rest.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </Select>
            </label>
            <Button variant="outline" disabled={!other} onClick={() => openIntro(other)}>
              Take test
            </Button>
          </Card>
        </>
      )}

      <Dialog open={intro !== null} onOpenChange={(v) => !v && setIntro(null)}>
        <DialogContent title={`${intro ?? ""} skill test`}>
          <ul className="list-disc space-y-1.5 pl-5 text-sm">
            <li>
              {o.questions} multiple-choice questions, {o.minutes} minutes.
            </li>
            <li>Score {o.passPercent}% or more to verify the skill and earn a badge. Below that, you retest with new questions.</li>
            <li>
              The test runs in <b>full screen</b>. Leaving full screen, switching tab or window ends it immediately, and the attempt counts as failed.
            </li>
            <li>Do not use AI tools, notes or other people. Copy, paste and right-click are off.</li>
          </ul>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="outline" onClick={() => setIntro(null)}>
              Not now
            </Button>
            <Button onClick={() => intro && begin(intro)}>
              Start in full screen
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {session?.phase === "loading" && (
        <Overlay className="z-[100] flex items-center justify-center bg-paper p-6">
          <Loader title={`Getting your ${session.skill} questions ready...`} sub="Stay in full screen. This takes a few seconds." />
        </Overlay>
      )}
      {session?.phase === "running" && (
        <Runner
          key={session.started.id}
          t={session.started}
          onResult={(result) => {
            setSession({ phase: "result", skill: session.skill, result });
            if (result.status === "failed") prepare(session.skill); // the retest paper is written while they read the review
          }}
          onEnded={(reason) => {
            setSession({ phase: "ended", skill: session.skill, reason });
            prepare(session.skill);
          }}
          onError={(message) => setSession({ phase: "error", skill: session.skill, message })}
        />
      )}
      {session?.phase === "ended" && (
        <Overlay className="z-[110] flex items-center justify-center bg-ink/70 p-4">
          <div role="alertdialog" aria-modal="true" aria-label="Test ended" className="contents">
          <div className="w-full max-w-md space-y-3 rounded-xl bg-white p-6 shadow-xl">
            <h2 className="text-xl font-semibold">Test ended</h2>
            <p className="text-sm">
              <b>{REASON[session.reason] ?? REASON.other}</b> The test must stay in full screen on this tab, so this attempt is over and counts as failed.
            </p>
            <p className="text-sm text-claim">Your skill status did not change. You can retest now with new questions.</p>
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="outline" onClick={finish}>
                Back to skill tests
              </Button>
              <Button onClick={() => begin(session.skill)}>
                Retest with new questions
              </Button>
            </div>
          </div>
          </div>
        </Overlay>
      )}
    </>
  );
}
