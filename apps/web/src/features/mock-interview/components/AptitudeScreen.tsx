"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { type SessionView } from "@/features/mock-interview/schemas/types";
import { useAptitudeDeck } from "@/features/mock-interview/hooks/useAptitudeDeck";
import { errorText, fmtClock, pct } from "@/features/mock-interview/format";
import { useSession } from "@/features/mock-interview/hooks/useSession";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogClose, DialogContent } from "@/components/ui/dialog";
import { Loader } from "@/components/shared/Loader";
import { Table, Td, Th } from "@/components/ui/table";
import { useToast } from "@/components/providers";
import { Bar, Kbd, Notice, ScoreRing, Skeleton, toneFor } from "@/features/mock-interview/components/bits";
import { cn } from "@/lib/utils";

interface TopicStat { correct: number; total: number; marks: number; marksTotal: number }
interface Result { total: number; attempted: number; correct: number; incorrect: number; unattempted: number; percent: number; accuracy: number; byTopic: Record<string, TopicStat>; byCategory: Record<string, TopicStat>; timing: { usedSec: number; expectedSec: number; avgPerQuestionSec: number; ratio: number }; submittedBy?: string }
interface Review { qid: string; order: number; statement: string; options: string[]; topic: string; category: string; correctIndex: number; explanation: string; selected: number | null; status: "correct" | "incorrect" | "unattempted"; marks: number }
interface Analysis { status: string; data?: { summary: string; reasoning: string; timeManagement: string; strongTopics: string[]; weakTopics: string[]; practiceAreas: string[] }; error?: string }

export function AptitudeScreen() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useSession(id);
  const s = q.data;
  const refresh = () => qc.invalidateQueries({ queryKey: ["aimock"] });
  const start = useMutation({ mutationFn: () => api(`/aimock/sessions/${id}/aptitude/start`, { body: {} }), onSuccess: refresh, onError: (e) => toast(errorText(e)) });
  const retry = useMutation({ mutationFn: () => api(`/aimock/sessions/${id}/resume`, { body: {} }), onSuccess: refresh, onError: (e) => toast(errorText(e)) });

  if (!s) return <div className="p-6"><Skeleton className="h-64" /></div>;
  if (s.state === "APTITUDE_IN_PROGRESS") return <Exam session={s} onDone={refresh} />;
  if (["APTITUDE_COMPLETED", "GENERATING_CODING_TEST", "CODING_IN_PROGRESS", "CODING_COMPLETED", "INTERVIEW_LOBBY", "INTERVIEW_IN_PROGRESS", "INTERVIEW_COMPLETED", "EVALUATING", "COMPLETED"].includes(s.state)) return <ResultView session={s} />;

  return (
    <Shell back={`/student/practice/${id}`} title="Round 1 · Aptitude assessment">
      {s.state === "CREATED" && (
        <Card>
          <CardContent className="space-y-4">
            <h2 className="font-sans text-lg font-semibold">Before you begin</h2>
            <ul className="list-disc space-y-1.5 pl-5 text-sm text-foreground/80">
              <li>{s.rounds.aptitude.questions} questions generated fresh for you, covering quantitative, logical, verbal, data interpretation, analytical and problem-solving skills.</li>
              <li>You have {s.rounds.aptitude.minutes} minutes. The clock runs on the server, so refreshing the page does not reset it. The test submits itself when time runs out.</li>
              <li>One question at a time. You can move back and forth, mark questions for review and clear a response. Answers are saved as you go.</li>
              <li>There is no negative marking. Answers and explanations appear only after you submit.</li>
            </ul>
            <Button disabled={start.isPending} onClick={() => start.mutate()}>{start.isPending ? "Starting..." : "Start assessment"}</Button>
          </CardContent>
        </Card>
      )}
      {s.state === "GENERATING_APTITUDE" && <Loader title="Writing and checking your questions" sub="Your first questions are being generated and checked (options are tested for duplicates and arithmetic is recomputed). This takes about 10 to 20 seconds; the rest are prepared while you answer." />}
      {s.state === "FAILED" && s.failedFrom === "GENERATING_APTITUDE" && (
        <Notice tone="red" title="Could not prepare the assessment" action={<Button disabled={retry.isPending} onClick={() => retry.mutate()}>Try again</Button>}>{s.error}</Notice>
      )}
      {["ABANDONED", "EXPIRED"].includes(s.state) && <Notice title="This attempt is over">Start a new mock interview from the dashboard.</Notice>}
    </Shell>
  );
}

function Shell({ title, back, children }: { title: string; back: string; children: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-3xl space-y-4 p-4 md:p-8">
      <div>
        <Link href={back} className="text-xs text-progress underline underline-offset-2">Back to overview</Link>
        <h1 className="mt-1 text-2xl font-semibold">{title}</h1>
      </div>
      {children}
    </div>
  );
}

// ------------------------------------------------------------------ the exam

function Exam({ session, onDone }: { session: SessionView; onDone: () => void }) {
  const id = session.id;
  const toast = useToast();
  const { deck: d, isLoading, questions: qs, generation, preparing, expectedTotal } = useAptitudeDeck(id);
  const [idx, setIdx] = useState(0);
  const [sel, setSel] = useState<Record<string, number | null>>({});
  const [marked, setMarked] = useState<Record<string, boolean>>({});
  const [spent, setSpent] = useState<Record<string, number>>({});
  const [now, setNow] = useState(() => Date.now());
  const [confirm, setConfirm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [saveErr, setSaveErr] = useState(false);
  const enteredAt = useRef(Date.now());
  const offset = useRef(0);
  const submitted = useRef(false);

  useEffect(() => {
    if (!d) return;
    offset.current = new Date(d.serverNow).getTime() - Date.now();
    // The deck is refetched while more questions arrive: what the student has done locally always wins over the server copy.
    setSel((p) => ({ ...Object.fromEntries(Object.entries(d.responses).map(([k, v]) => [k, v.selected])), ...p }));
    setMarked((p) => ({ ...Object.fromEntries(Object.entries(d.responses).map(([k, v]) => [k, v.marked])), ...p }));
    setSpent((p) => ({ ...Object.fromEntries(Object.entries(d.responses).map(([k, v]) => [k, v.timeSpentSec])), ...p }));
  }, [d]);

  const cur = qs[idx];
  const remaining = d ? Math.max(0, Math.floor((new Date(d.deadlineAt).getTime() - (now + offset.current)) / 1000)) : 0;

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (!submitted.current) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  const save = useCallback(
    async (qid: string, body: { selected?: number | null; marked?: boolean; timeSpentSec?: number }) => {
      try {
        await api(`/aimock/sessions/${id}/aptitude/answers/${qid}`, { method: "PUT", body });
        setSaveErr(false);
      } catch {
        setSaveErr(true);
      }
    },
    [id],
  );

  /** Time on the question being left is added to what it already had, then saved with the answer state. */
  const flush = useCallback(() => {
    if (!cur) return;
    const add = Math.round((Date.now() - enteredAt.current) / 1000);
    enteredAt.current = Date.now();
    if (add <= 0) return;
    const total = (spent[cur.qid] ?? 0) + add;
    setSpent((p) => ({ ...p, [cur.qid]: total }));
    void save(cur.qid, { timeSpentSec: total });
  }, [cur, spent, save]);

  const go = useCallback(
    (n: number) => {
      if (!qs.length) return;
      flush();
      setIdx(Math.max(0, Math.min(qs.length - 1, n)));
    },
    [flush, qs.length],
  );

  const choose = (o: number) => {
    if (!cur) return;
    setSel((p) => ({ ...p, [cur.qid]: o }));
    void save(cur.qid, { selected: o });
  };
  const clear = () => {
    if (!cur) return;
    setSel((p) => ({ ...p, [cur.qid]: null }));
    void save(cur.qid, { selected: null });
  };
  const toggleMark = () => {
    if (!cur) return;
    const v = !marked[cur.qid];
    setMarked((p) => ({ ...p, [cur.qid]: v }));
    void save(cur.qid, { marked: v });
  };

  const submit = useCallback(
    async (auto = false) => {
      if (submitted.current) return;
      submitted.current = true;
      setSubmitting(true);
      flush();
      try {
        await api(`/aimock/sessions/${id}/aptitude/submit`, { body: {} });
        if (auto) toast("Time is up. Your answers were submitted.", "success");
        onDone();
      } catch (e) {
        submitted.current = false;
        setSubmitting(false);
        toast(errorText(e));
      }
    },
    [flush, id, onDone, toast],
  );

  useEffect(() => {
    if (d && remaining <= 0 && !submitted.current) void submit(true);
  }, [d, remaining, submit]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (confirm || (e.target as HTMLElement)?.tagName === "INPUT") return;
      if (e.key === "ArrowRight") go(idx + 1);
      else if (e.key === "ArrowLeft") go(idx - 1);
      else if (/^[1-4]$/.test(e.key)) choose(Number(e.key) - 1);
      else if (/^[a-dA-D]$/.test(e.key)) choose(e.key.toLowerCase().charCodeAt(0) - 97);
      else if (e.key.toLowerCase() === "m") toggleMark();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const stats = useMemo(() => {
    const answered = qs.filter((x) => sel[x.qid] !== null && sel[x.qid] !== undefined).length;
    return { answered, unanswered: qs.length - answered, marked: qs.filter((x) => marked[x.qid]).length };
  }, [qs, sel, marked]);

  if (isLoading || !cur) return <div className="p-6"><Loader title="Loading your assessment" /></div>;
  const low = remaining <= 300;

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="sticky top-0 z-10 border-b border-border bg-card">
        <div className="mx-auto flex max-w-6xl items-center gap-4 px-4 py-2.5">
          <div className="min-w-0">
            <p className="text-xs text-muted-foreground">Round 1 · Aptitude assessment</p>
            <p className="truncate text-sm font-medium">Question {idx + 1} of {expectedTotal}</p>
          </div>
          <div className="hidden flex-1 md:block" aria-hidden>
            <Bar value={(stats.answered / Math.max(1, expectedTotal)) * 100} tone="seal" />
            <p className="mt-1 text-[11px] text-muted-foreground">{stats.answered} answered · {expectedTotal - stats.answered} left · {stats.marked} marked</p>
          </div>
          <div className={cn("ml-auto rounded-lg border px-3 py-1.5 font-mono text-lg tabular-nums", low ? "border-blocked/40 bg-blocked-soft text-blocked" : "border-border bg-background")} role="timer" aria-label={`Time remaining ${fmtClock(remaining)}`}>
            {fmtClock(remaining)}
          </div>
          <Button onClick={() => { flush(); setConfirm(true); }} disabled={submitting}>Submit</Button>
        </div>
      </header>

      {generation?.status === "partial" && <div className="bg-attention-soft px-4 py-1.5 text-center text-xs text-attention" role="status">Only {generation.loaded} of {generation.target} questions could be prepared. Your score counts the questions you were given.</div>}
      {saveErr && <div className="bg-attention-soft px-4 py-1.5 text-center text-xs text-attention" role="alert">Your last change could not be saved. Check your connection; it will be saved on your next click.</div>}

      <div className="mx-auto grid w-full max-w-6xl flex-1 gap-4 p-4 md:grid-cols-[1fr_17rem]">
        <main className="flex min-w-0 flex-col">
          <Card className="flex-1">
            <CardContent className="space-y-5">
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span className="rounded bg-secondary px-2 py-0.5">{cur.category}</span>
                <span>{cur.topic}</span>
                <span className="ml-auto">{cur.marks} {cur.marks === 1 ? "mark" : "marks"} · about {Math.round(cur.expectedSeconds / 5) * 5}s</span>
              </div>
              <p className="whitespace-pre-line text-[17px] leading-relaxed">{cur.statement}</p>
              <fieldset className="space-y-2.5">
                <legend className="sr-only">Choose one answer</legend>
                {cur.options.map((o, i) => {
                  const on = sel[cur.qid] === i;
                  return (
                    <label key={i} className={cn("flex cursor-pointer items-start gap-3 rounded-lg border px-4 py-3 text-[15px] transition-colors", on ? "border-progress bg-progress-soft" : "border-border bg-card hover:bg-background")}>
                      <input type="radio" className="sr-only" name={`q-${cur.qid}`} checked={on} onChange={() => choose(i)} />
                      <span className={cn("mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-xs font-medium", on ? "border-progress bg-progress text-white" : "border-border text-muted-foreground")} aria-hidden>{"ABCD"[i]}</span>
                      <span>{o}</span>
                    </label>
                  );
                })}
              </fieldset>
            </CardContent>
          </Card>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button variant="outline" onClick={() => go(idx - 1)} disabled={idx === 0}>Previous</Button>
            {preparing && idx === qs.length - 1 ? (
              <Button variant="outline" disabled aria-live="polite">Preparing next questions...</Button>
            ) : (
              <Button variant="outline" onClick={() => go(idx + 1)} disabled={idx === qs.length - 1}>Next</Button>
            )}
            <Button variant="ghost" onClick={toggleMark} aria-pressed={Boolean(marked[cur.qid])}>{marked[cur.qid] ? "Unmark review" : "Mark for review"}</Button>
            <Button variant="ghost" onClick={clear} disabled={sel[cur.qid] === null || sel[cur.qid] === undefined}>Clear response</Button>
            <span className="ml-auto hidden text-xs text-muted-foreground lg:block"><Kbd>1-4</Kbd> choose · <Kbd>←</Kbd><Kbd>→</Kbd> move · <Kbd>M</Kbd> mark</span>
          </div>
        </main>

        <aside aria-label="Question palette" className="rounded-xl border border-border bg-card p-4 md:sticky md:top-20 md:self-start">
          <h2 className="mb-2 font-sans text-sm font-semibold">Questions</h2>
          <div className="grid grid-cols-6 gap-1.5 md:grid-cols-5">
            {qs.map((x, i) => {
              const a = sel[x.qid] !== null && sel[x.qid] !== undefined;
              return (
                <button key={x.qid} onClick={() => go(i)} aria-label={`Question ${i + 1}${a ? ", answered" : ", unanswered"}${marked[x.qid] ? ", marked for review" : ""}`} aria-current={i === idx ? "true" : undefined}
                  className={cn("relative h-9 rounded-md border text-xs font-medium transition-colors", i === idx ? "border-foreground bg-sidebar text-white" : a ? "border-verified/50 bg-verified-soft text-verified" : "border-border bg-card text-muted-foreground hover:bg-background", marked[x.qid] && "ring-2 ring-attention ring-offset-1")}>
                  {i + 1}
                </button>
              );
            })}
            {preparing && Array.from({ length: Math.max(0, expectedTotal - qs.length) }, (_, i) => (
              <span key={`pending-${i}`} aria-label={`Question ${qs.length + i + 1}, still being prepared`} className="h-9 animate-pulse rounded-md border border-dashed border-border bg-background" />
            ))}
          </div>
          <dl className="mt-4 space-y-1 text-xs text-muted-foreground">
            <div className="flex items-center gap-2"><span className="h-3 w-3 rounded border border-verified/50 bg-verified-soft" />Answered ({stats.answered})</div>
            <div className="flex items-center gap-2"><span className="h-3 w-3 rounded border border-border bg-card" />Not answered ({stats.unanswered})</div>
            <div className="flex items-center gap-2"><span className="h-3 w-3 rounded ring-2 ring-attention" />Marked for review ({stats.marked})</div>
          </dl>
        </aside>
      </div>

      <Dialog open={confirm} onOpenChange={setConfirm}>
        <DialogContent title="Submit the assessment?">
          <p className="text-sm text-foreground/80">You have answered {stats.answered} of {expectedTotal} questions{stats.marked ? `, and ${stats.marked} are marked for review` : ""}. You cannot change answers after submitting.</p>
          {preparing && qs.length < expectedTotal && <p className="mt-2 text-sm text-attention">Only {qs.length} of {expectedTotal} questions are ready. Submitting now scores the {qs.length} you were given.</p>}
          {stats.unanswered > 0 && <p className="mt-2 text-sm text-attention">{stats.unanswered} {stats.unanswered === 1 ? "question is" : "questions are"} unanswered.</p>}
          <div className="mt-4 flex justify-end gap-2">
            <DialogClose render={<Button variant="outline" />}>Keep working</DialogClose>
            <Button disabled={submitting} onClick={() => { setConfirm(false); void submit(false); }}>{submitting ? "Submitting..." : "Submit now"}</Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ------------------------------------------------------------------ results

function ResultView({ session }: { session: SessionView }) {
  const router = useRouter();
  const res = useQuery({
    queryKey: ["aimock", "aptitude-result", session.id],
    queryFn: () => api<{ result: Result; analysis: Analysis | null; review: Review[] }>(`/aimock/sessions/${session.id}/aptitude/result`),
    refetchInterval: (q) => (q.state.data?.analysis?.status === "ready" || q.state.data?.analysis?.status === "failed" ? false : 2500),
  });
  const [open, setOpen] = useState<string | null>(null);
  const r = res.data?.result;
  const cutoff = 50;
  const canNext = session.state === "APTITUDE_COMPLETED";
  return (
    <Shell back={`/student/practice/${session.id}`} title="Round 1 · Your results">
      {!r ? <Skeleton className="h-64" /> : (
        <>
          <Card>
            <CardContent className="flex flex-wrap items-center gap-6">
              <ScoreRing value={r.percent} label="Score" size={112} />
              <dl className="grid flex-1 grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-3">
                {[["Questions", r.total], ["Correct", r.correct], ["Incorrect", r.incorrect], ["Unattempted", r.unattempted], ["Accuracy", pct(r.accuracy)], ["Time used", fmtClock(r.timing.usedSec)]].map(([k, v]) => (
                  <div key={String(k)}><dt className="text-xs text-muted-foreground">{k}</dt><dd className="font-display text-xl font-semibold">{v}</dd></div>
                ))}
              </dl>
            </CardContent>
          </Card>
          <Notice tone={r.percent >= cutoff ? "green" : "amber"} title={r.percent >= cutoff ? "You would have moved on to Round 2" : "You would not have moved on to Round 2"}>
            A simulated process might use a {cutoff}% cut-off here. For practice you can continue anyway, and nothing here affects your real placement eligibility.
          </Notice>
          <Card>
            <CardContent>
              <h2 className="mb-2 font-sans text-sm font-semibold">Topic-wise performance</h2>
              <Table>
                <thead><tr><Th>Category</Th><Th>Correct</Th><Th className="w-1/2">Score</Th></tr></thead>
                <tbody>
                  {Object.entries(r.byCategory).map(([k, v]) => {
                    const p = v.marksTotal ? (v.marks / v.marksTotal) * 100 : 0;
                    return <tr key={k}><Td>{k}</Td><Td>{v.correct}/{v.total}</Td><Td><div className="flex items-center gap-2"><Bar value={p} tone={toneFor(p)} className="flex-1" /><span className="w-10 text-right text-xs tabular-nums">{Math.round(p)}%</span></div></Td></tr>;
                  })}
                </tbody>
              </Table>
              <p className="mt-2 text-xs text-muted-foreground">Time: you used {pct(r.timing.ratio * 100)} of the time the questions were expected to take ({fmtClock(r.timing.avgPerQuestionSec)} on average per question).</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent>
              <h2 className="mb-2 font-sans text-sm font-semibold">AI analysis</h2>
              {res.data?.analysis?.status === "ready" && res.data.analysis.data ? (
                <div className="space-y-3 text-sm">
                  <p>{res.data.analysis.data.summary}</p>
                  <p><b>Reasoning: </b>{res.data.analysis.data.reasoning}</p>
                  <p><b>Time management: </b>{res.data.analysis.data.timeManagement}</p>
                  {!!res.data.analysis.data.practiceAreas.length && <div><b>Practise next</b><ul className="mt-1 list-disc pl-5">{res.data.analysis.data.practiceAreas.map((x) => <li key={x}>{x}</li>)}</ul></div>}
                  <p className="text-xs text-muted-foreground">AI-generated explanation of your measured results. The scores above come from the answer key.</p>
                </div>
              ) : res.data?.analysis?.status === "failed" ? (
                <p className="text-sm text-muted-foreground">The AI analysis could not be produced. Your scores above are unaffected.</p>
              ) : <Loader compact title="Analysing your answers" />}
            </CardContent>
          </Card>
          <Card>
            <CardContent>
              <h2 className="mb-2 font-sans text-sm font-semibold">Answers and explanations</h2>
              <ul className="divide-y divide-line">
                {res.data!.review.map((q) => (
                  <li key={q.qid} className="py-2">
                    <button className="flex w-full items-start gap-3 text-left text-sm" aria-expanded={open === q.qid} onClick={() => setOpen(open === q.qid ? null : q.qid)}>
                      <span className={cn("mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] text-white", q.status === "correct" ? "bg-verified" : q.status === "incorrect" ? "bg-blocked" : "bg-secondary")} aria-label={q.status}>{q.status === "correct" ? "✓" : q.status === "incorrect" ? "✗" : "–"}</span>
                      <span className="flex-1"><span className="text-xs text-muted-foreground">{q.order}. {q.topic}</span><br />{q.statement}</span>
                    </button>
                    {open === q.qid && (
                      <div className="ml-8 mt-2 space-y-1 text-sm">
                        {q.options.map((o, i) => <p key={i} className={cn(i === q.correctIndex ? "font-medium text-verified" : i === q.selected ? "text-blocked" : "text-muted-foreground")}>{"ABCD"[i]}. {o}{i === q.correctIndex ? " (correct)" : i === q.selected ? " (your answer)" : ""}</p>)}
                        <p className="mt-2 rounded-lg bg-background p-3 text-foreground/80">{q.explanation}</p>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
          <div className="flex gap-2 pb-6">
            {canNext && <Button onClick={() => router.push(`/student/practice/${session.id}/coding`)}>Continue to Round 2</Button>}
            {!canNext && <Button asChild variant="outline"><Link href={`/student/practice/${session.id}`}>Back to overview</Link></Button>}
          </div>
        </>
      )}
    </Shell>
  );
}
