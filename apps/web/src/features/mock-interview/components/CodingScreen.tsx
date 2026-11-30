"use client";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { type Meta, type SessionView } from "@/features/mock-interview/schemas/types";
import { errorText, fmtClock } from "@/features/mock-interview/format";
import { useSession } from "@/features/mock-interview/hooks/useSession";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogClose, DialogContent } from "@/components/ui/dialog";
import { Loader } from "@/components/shared/Loader";
import { Select } from "@/components/ui/input";
import { useToast } from "@/components/providers";
import { Bar, Notice, ScoreRing, Skeleton, toneFor } from "@/features/mock-interview/components/bits";
import { ProblemSkeleton } from "@/features/mock-interview/components/ProblemSkeleton";
import { VerdictBanner } from "@/features/mock-interview/components/VerdictBanner";
import { useCodingDeck } from "@/features/mock-interview/hooks/useCodingDeck";
import type { CodingGeneration, RunVerdict } from "@/features/mock-interview/schemas/types";
import { cn } from "@/lib/utils";

const Monaco = dynamic(() => import("@monaco-editor/react"), { ssr: false, loading: () => <div className="flex h-full items-center justify-center text-sm text-muted-foreground">Loading editor...</div> });

interface TestRow { index: number; public: boolean; passed: boolean; status: string; timeMs: number; memoryKb: number; expected?: string; actual?: string; stdout?: string; stderr?: string }
interface Run { kind: "tests" | "custom"; verdict: RunVerdict | null; compile: { ok: boolean; output: string }; results: TestRow[]; passed: number; total: number; maxTimeMs: number; maxMemoryKb: number }
interface Sub { id: string; final: boolean; verdict: RunVerdict | null; language: string; compile: { ok: boolean; output: string }; passed: number | null; total: number | null; maxTimeMs: number; maxMemoryKb: number; results: TestRow[]; score: Score | null; evaluation: { status: string; error?: string; data?: Evaluation } | null }
interface Score { functional: number; total: number; capped: boolean; dims: { efficiency: number; quality: number; edgeCases: number; bestPractices: number }; weights: { functional: number; efficiency: number; quality: number; edgeCases: number; bestPractices: number }; aiUnavailable?: boolean }
interface Evaluation { observedTimeComplexity: string; observedSpaceComplexity: string; summary: string; mistakes: string[]; improvements: string[]; potentialBugs: string[] }
interface Challenge {
  id: string; order: number; title: string; statement: string; inputSpec: string; outputSpec: string; constraints: string[];
  samples: Array<{ input: string; output: string; explanation: string }>; publicTests: Array<{ index: number; input: string; expected: string }>; hiddenTestCount: number;
  starter: Record<string, string>; expectedTimeComplexity: string; expectedSpaceComplexity: string; topic: string; hints: string[];
  limits: { timeMs: number; memoryMb: number }; draft: { language: string; code: string } | null; submission: Sub | null;
}
interface CodingData { challenges: Challenge[]; generation: CodingGeneration; deadlineAt: string; serverNow: string; readOnly: boolean }
interface RoundResult { percent: number; submitted: number; challenges: number; passed: number; total: number; items: Array<{ challengeId: string; title: string; topic: string; submitted: boolean; passed: number; total: number; score: Score & { total: number }; evaluation: { status: string; data?: Evaluation } | null; expected: { time: string; space: string } }> }

export function CodingScreen() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useSession(id);
  const meta = useQuery({ queryKey: ["aimock", "meta"], queryFn: () => api<Meta>("/aimock/meta"), staleTime: 60_000 });
  const s = q.data;
  const refresh = () => qc.invalidateQueries({ queryKey: ["aimock"] });
  const start = useMutation({ mutationFn: () => api(`/aimock/sessions/${id}/coding/start`, { body: {} }), onSuccess: refresh, onError: (e) => toast(errorText(e)) });
  const router = useRouter();
  const skip = useMutation({
    mutationFn: async () => {
      await api(`/aimock/sessions/${id}/coding/skip`, { body: {} });
      await api(`/aimock/sessions/${id}/interview/lobby`, { body: {} });
    },
    onSuccess: () => {
      refresh();
      router.push(`/student/practice/${id}/lobby`);
    },
    onError: (e) => toast(errorText(e)),
  });
  const retry = useMutation({ mutationFn: () => api(`/aimock/sessions/${id}/resume`, { body: {} }), onSuccess: refresh, onError: (e) => toast(errorText(e)) });

  if (!s) return <div className="p-6"><Skeleton className="h-64" /></div>;
  if ((s.state === "CODING_IN_PROGRESS" || s.state === "GENERATING_CODING_TEST") && meta.data) return <Workspace session={s} meta={meta.data} onChange={refresh} />;
  if (s.rounds.coding.skipped && ["CODING_COMPLETED", "INTERVIEW_LOBBY", "INTERVIEW_IN_PROGRESS", "INTERVIEW_COMPLETED", "EVALUATING", "COMPLETED"].includes(s.state)) {
    return (
      <div className="mx-auto max-w-3xl space-y-4 p-4 md:p-8">
        <Link href={`/student/practice/${id}`} className="text-xs text-progress underline underline-offset-2">Back to overview</Link>
        <Notice tone="amber" title="Round 2 was skipped">The code runner was not available, so the coding round was skipped and has no score. You can take a full attempt, including Round 2, once it is available.</Notice>
      </div>
    );
  }
  if (["CODING_COMPLETED", "INTERVIEW_LOBBY", "INTERVIEW_IN_PROGRESS", "INTERVIEW_COMPLETED", "EVALUATING", "COMPLETED"].includes(s.state)) return <Results session={s} />;

  const ex = meta.data?.services.codeExecution;
  return (
    <div className="mx-auto max-w-3xl space-y-4 p-4 md:p-8">
      <div>
        <Link href={`/student/practice/${id}`} className="text-xs text-progress underline underline-offset-2">Back to overview</Link>
        <h1 className="mt-1 text-2xl font-semibold">Round 2 · Machine coding test</h1>
      </div>
      {s.state === "APTITUDE_COMPLETED" && (
        <Card>
          <CardContent className="space-y-4">
            <ul className="list-disc space-y-1.5 pl-5 text-sm text-foreground/80">
              <li>{s.rounds.coding.challenges} {s.rounds.coding.challenges === 1 ? "challenge" : "challenges"}, {s.rounds.coding.minutes} minutes in total, written for {s.config.role} in your language of choice ({s.config.language}).</li>
              <li>Programs read from standard input and print to standard output. <b>Run code</b> checks the visible tests; <b>Submit solution</b> also runs hidden tests and counts once.</li>
              <li>Your code runs in an isolated sandbox with time, memory and output limits and no network. It never runs on Praman&apos;s servers.</li>
              <li>After you submit, an AI reviewer comments on efficiency, quality and edge cases. Whether your code works is decided only by the executed tests.</li>
            </ul>
            {ex && !ex.configured && <Notice tone="amber" title="Code runner not configured">This round needs a secure code execution service (Piston or Judge0). Ask your administrator to set PISTON_URL or JUDGE0_URL; see docs/AI_MOCK_INTERVIEW.md.</Notice>}
            {ex?.configured && !ex.reachable && <Notice tone="amber" title="Code runner not reachable">The execution service is configured but is not answering right now. Try again in a minute.</Notice>}
            <div className="flex flex-wrap items-center gap-3">
              <Button disabled={start.isPending || !ex?.configured || !ex.reachable} onClick={() => start.mutate()}>{start.isPending ? "Starting..." : "Start coding round"}</Button>
              {ex && !(ex.configured && ex.reachable) && (
                <Button variant="outline" disabled={skip.isPending} onClick={() => skip.mutate()}>{skip.isPending ? "Moving on..." : "Skip Round 2 for now and go to the interview"}</Button>
              )}
            </div>
            {ex && !(ex.configured && ex.reachable) && <p className="text-xs text-muted-foreground">Skipping leaves Round 2 unscored. Your report will say so, and the other rounds are re-weighted instead of guessing a coding score.</p>}
          </CardContent>
        </Card>
      )}
      {s.state === "FAILED" && s.failedFrom === "GENERATING_CODING_TEST" && <Notice tone="red" title="Could not prepare the coding challenges" action={<Button disabled={retry.isPending} onClick={() => retry.mutate()}>Try again</Button>}>{s.error}</Notice>}
      {["CREATED", "GENERATING_APTITUDE", "APTITUDE_IN_PROGRESS"].includes(s.state) && <Notice title="Finish Round 1 first"><Link className="underline" href={`/student/practice/${id}/aptitude`}>Go to the aptitude assessment</Link></Notice>}
      {["ABANDONED", "EXPIRED"].includes(s.state) && <Notice title="This attempt is over">Start a new mock interview from the dashboard.</Notice>}
    </div>
  );
}

/** What the editor holds before the first challenge exists. Replaced by the real starter if the student has typed nothing. */
const shellCode = (lang: string): string => (lang === "python" ? "# Your starter code appears here when the challenge is ready.\n" : "// Your starter code appears here when the challenge is ready.\n");

const STATUS_TEXT: Record<string, string> = { ok: "Passed", compile_error: "Compile error", runtime_error: "Runtime error", timeout: "Time limit exceeded", memory_limit: "Memory limit exceeded", output_limit: "Output limit exceeded", internal_error: "Execution error", not_run: "Not run" };

function Workspace({ session, meta, onChange }: { session: SessionView; meta: Meta; onChange: () => void }) {
  const id = session.id;
  const toast = useToast();
  const router = useRouter();
  const { deck, isLoading } = useCodingDeck(id, session.state === "CODING_IN_PROGRESS");
  const d = deck as unknown as CodingData | undefined;
  const [active, setActive] = useState(0);
  const [lang, setLang] = useState(session.config.language);
  const [codes, setCodes] = useState<Record<string, string>>({}); // `${challengeId}:${lang}` -> code
  const [tab, setTab] = useState<"problem" | "examples" | "tests">("problem");
  const [out, setOut] = useState<"console" | "tests">("console");
  const [run, setRun] = useState<Run | null>(null);
  const [consoleText, setConsoleText] = useState("Run your code to see output here.");
  const [custom, setCustom] = useState("");
  const [busy, setBusy] = useState<"run" | "submit" | null>(null);
  const [subs, setSubs] = useState<Record<string, Sub>>({});
  const [finish, setFinish] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const offset = useRef(0);
  const finished = useRef(false);
  const langSeeded = useRef(false);

  useEffect(() => {
    if (!d) return;
    offset.current = new Date(d.serverNow).getTime() - Date.now();
    const init: Record<string, string> = {};
    const subInit: Record<string, Sub> = {};
    for (const c of d.challenges) {
      for (const l of meta.languages) init[`${c.id}:${l.id}`] = c.starter[l.id] ?? "";
      if (c.draft) init[`${c.id}:${c.draft.language}`] = c.draft.code;
      if (c.submission) subInit[c.id] = c.submission;
    }
    // The deck is refetched while challenges keep arriving: what the student typed (or already submitted) must survive that.
    setCodes((p) => {
      const next = { ...init, ...p };
      const first = d.challenges[0];
      // Code typed in the editor before the challenge existed carries over to challenge 1.
      if (first) for (const l of meta.languages) if (p[`shell:${l.id}`] !== undefined && p[`shell:${l.id}`] !== shellCode(l.id) && p[`${first.id}:${l.id}`] === undefined) next[`${first.id}:${l.id}`] = p[`shell:${l.id}`];
      return next;
    });
    setSubs((p) => ({ ...p, ...subInit }));
    const dl = d.challenges.find((c) => c.draft)?.draft?.language;
    if (dl && !langSeeded.current) setLang(dl);
    langSeeded.current = true;
  }, [d, meta.languages]);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, []);

  const ch = d?.challenges[active];
  const key = ch ? `${ch.id}:${lang}` : `shell:${lang}`;
  const code = codes[key] ?? (ch ? "" : shellCode(lang));
  const remaining = d ? Math.max(0, Math.floor((new Date(d.deadlineAt).getTime() - (now + offset.current)) / 1000)) : 0;
  const generating = !d || d.generation.status === "generating";
  const monacoLang = meta.languages.find((l) => l.id === lang)?.monaco ?? "python";
  const mySub = ch ? subs[ch.id] : undefined;
  const submittedCount = Object.keys(subs).length;

  // autosave the draft
  const draftTimer = useRef<ReturnType<typeof setTimeout>>();
  const saveDraft = useCallback(
    (cid: string, l: string, c: string) => {
      clearTimeout(draftTimer.current);
      draftTimer.current = setTimeout(() => void api(`/aimock/sessions/${id}/coding/${cid}/draft`, { method: "PUT", body: { language: l, code: c } }).catch(() => undefined), 1500);
    },
    [id],
  );

  // poll the AI evaluation of a final submission
  useEffect(() => {
    const pending = Object.entries(subs).filter(([, v]) => v.evaluation?.status === "pending" && v.total !== null);
    if (!pending.length) return;
    const t = setInterval(async () => {
      for (const [cid] of pending) {
        try {
          const r = await api<{ submission: Sub | null }>(`/aimock/sessions/${id}/coding/${cid}/submission`);
          if (r.submission && r.submission.evaluation?.status !== "pending") setSubs((p) => ({ ...p, [cid]: r.submission! }));
        } catch { /* try again next tick */ }
      }
    }, 3000);
    return () => clearInterval(t);
  }, [subs, id]);

  const finishRound = useCallback(async () => {
    if (finished.current) return;
    finished.current = true;
    try {
      await api(`/aimock/sessions/${id}/coding/finish`, { body: {} });
      onChange();
      router.refresh();
    } catch (e) {
      finished.current = false;
      toast(errorText(e));
    }
  }, [id, onChange, router, toast]);
  useEffect(() => {
    if (d && remaining <= 0) void finishRound();
  }, [d, remaining, finishRound]);

  const doRun = async (withInput: boolean) => {
    if (!ch) return;
    setBusy("run");
    setOut("console");
    setConsoleText("Running...");
    try {
      const r = await api<{ run: Run }>(`/aimock/sessions/${id}/coding/${ch.id}/run`, { body: { language: lang, code, ...(withInput ? { stdin: custom } : {}) } });
      setRun(r.run);
      const x = r.run;
      if (!x.compile.ok) setConsoleText(`Compilation failed\n\n${x.compile.output}`);
      else if (x.kind === "custom") setConsoleText(`${x.results[0].status !== "ok" ? `${STATUS_TEXT[x.results[0].status]}\n` : ""}${x.results[0].stdout ?? ""}${x.results[0].stderr ? `\n${x.results[0].stderr}` : ""}` || "(no output)");
      else {
        const first = x.results.find((t) => !t.passed);
        setConsoleText(`${x.passed}/${x.total} visible tests passed · slowest ${x.maxTimeMs} ms · peak memory ${Math.round(x.maxMemoryKb / 1024)} MB${first ? `\n\nTest ${first.index + 1}: ${STATUS_TEXT[first.status] ?? first.status}${first.stderr ? `\n${first.stderr}` : ""}` : "\n\nAll visible tests passed. Submit to run the hidden tests."}`);
        setOut(first ? "tests" : "console");
      }
    } catch (e) {
      setConsoleText(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  const doSubmit = async () => {
    if (!ch) return;
    setBusy("submit");
    try {
      const r = await api<{ submission: Sub; alreadySubmitted: boolean }>(`/aimock/sessions/${id}/coding/${ch.id}/submit`, { body: { language: lang, code } });
      setSubs((p) => ({ ...p, [ch.id]: r.submission }));
      setRun({ kind: "tests", verdict: r.submission.verdict, compile: r.submission.compile, results: r.submission.results, passed: r.submission.passed ?? 0, total: r.submission.total ?? 0, maxTimeMs: r.submission.maxTimeMs, maxMemoryKb: r.submission.maxMemoryKb });
      setOut("tests");
      toast(r.alreadySubmitted ? "This challenge was already submitted; the first submission stands." : "Solution submitted.", "success");
    } catch (e) {
      toast(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  if (isLoading) return <div className="p-6"><Skeleton className="h-64" /></div>;
  const locked = Boolean(mySub);
  const ready = Boolean(ch);

  return (
    <div className="flex h-screen flex-col bg-background">
      <header className="flex flex-wrap items-center gap-3 border-b border-border bg-card px-4 py-2">
        <p className="text-xs text-muted-foreground">Round 2 · Machine coding</p>
        <nav className="flex gap-1" aria-label="Challenges">
          {(d?.challenges ?? []).map((c, i) => (
            <button key={c.id} onClick={() => { setActive(i); setRun(null); setConsoleText("Run your code to see output here."); }} aria-current={i === active ? "true" : undefined}
              className={cn("rounded-md border px-3 py-1 text-sm", i === active ? "border-foreground bg-sidebar text-white" : "border-border bg-card hover:bg-background")}>
              {i + 1}. {c.title.length > 24 ? `${c.title.slice(0, 22)}…` : c.title}{subs[c.id] ? " ✓" : ""}
            </button>
          ))}
          {generating && Array.from({ length: Math.max(0, (d?.generation.challengesTotal ?? Math.max(1, session.rounds.coding.challenges)) - (d?.challenges.length ?? 0)) }, (_, i) => (
            <span key={`pending-${i}`} aria-label={`Challenge ${(d?.challenges.length ?? 0) + i + 1}, still being prepared`} className="animate-pulse rounded-md border border-dashed border-border bg-background px-3 py-1 text-sm text-muted-foreground">{(d?.challenges.length ?? 0) + i + 1}. Preparing...</span>
          ))}
        </nav>
        <p className="text-xs text-muted-foreground" aria-live="polite">{ready ? `${submittedCount}/${d!.challenges.length} submitted${mySub ? " · this one is final" : ""}` : "Challenge in preparation"}</p>
        <div className="ml-auto flex items-center gap-2">
          {d ? (
            <div className={cn("rounded-md border px-2.5 py-1 font-mono text-sm tabular-nums", remaining <= 300 ? "border-blocked/40 bg-blocked-soft text-blocked" : "border-border bg-background")} role="timer" aria-label={`Time remaining ${fmtClock(remaining)}`}>{fmtClock(remaining)}</div>
          ) : (
            <div className="rounded-md border border-border bg-background px-2.5 py-1 text-xs text-muted-foreground" role="timer" aria-label="The clock starts when the challenge is ready">Clock starts when the challenge is ready</div>
          )}
          <Button variant="outline" disabled={!ready} onClick={() => setFinish(true)}>Finish round</Button>
        </div>
      </header>

      <div className="grid min-h-0 flex-1 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <section className="flex min-h-0 flex-col border-r border-border bg-card" aria-label="Problem">
          <div className="flex gap-1 border-b border-border px-3 pt-2" role="tablist">
            {(["problem", "examples", "tests"] as const).map((t) => (
              <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={cn("rounded-t-md px-3 py-1.5 text-sm capitalize", tab === t ? "border-b-2 border-foreground font-medium" : "text-muted-foreground")}>{t === "tests" ? "Test cases" : t}</button>
            ))}
          </div>
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 text-sm">
            {!ch && <ProblemSkeleton pending />}
            {ch && tab === "problem" && (
              <>
                <div><h2 className="font-sans text-lg font-semibold">{ch.title}</h2><p className="text-xs text-muted-foreground">{ch.topic} · expected {ch.expectedTimeComplexity} time, {ch.expectedSpaceComplexity} space</p></div>
                <p className="whitespace-pre-line leading-relaxed">{ch.statement}</p>
                <div><h3 className="font-sans text-xs font-semibold uppercase tracking-wide text-muted-foreground">Input</h3><p className="mt-1 whitespace-pre-line">{ch.inputSpec}</p></div>
                <div><h3 className="font-sans text-xs font-semibold uppercase tracking-wide text-muted-foreground">Output</h3><p className="mt-1 whitespace-pre-line">{ch.outputSpec}</p></div>
                <div><h3 className="font-sans text-xs font-semibold uppercase tracking-wide text-muted-foreground">Constraints</h3><ul className="mt-1 list-disc pl-5">{ch.constraints.map((c) => <li key={c}>{c}</li>)}</ul><p className="mt-1 text-xs text-muted-foreground">Limits: {ch.limits.timeMs / 1000}s per test, {ch.limits.memoryMb} MB.</p></div>
              </>
            )}
            {ch && tab === "examples" && ch.samples.map((x, i) => (
              <div key={i} className="space-y-2">
                <p className="font-medium">Example {i + 1}</p>
                <Pre label="Input" text={x.input} />
                <Pre label="Output" text={x.output} />
                {x.explanation && <p className="text-muted-foreground">{x.explanation}</p>}
              </div>
            ))}
            {ch && tab === "tests" && (
              <>
                <p className="text-muted-foreground">{ch.publicTests.length} visible tests. {ch.hiddenTestCount} more are hidden and run when you submit.</p>
                {ch.publicTests.map((t) => (
                  <div key={t.index} className="space-y-1"><p className="font-medium">Test {t.index + 1}</p><Pre label="Input" text={t.input} /><Pre label="Expected output" text={t.expected} /></div>
                ))}
              </>
            )}
          </div>
        </section>

        <section className="flex min-h-0 flex-col" aria-label="Editor and output">
          <div className="flex flex-wrap items-center gap-2 border-b border-border bg-card px-3 py-2">
            <label className="sr-only" htmlFor="lang">Programming language</label>
            <Select id="lang" value={lang} disabled={locked} onChange={(e) => { setLang(e.target.value); if (ch) saveDraft(ch.id, e.target.value, codes[`${ch.id}:${e.target.value}`] ?? ""); }}>
              {meta.languages.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
            </Select>
            <Button variant="ghost" disabled={locked} onClick={() => { if (ch && confirm("Reset to the starter code? Your changes to this language will be lost.")) setCodes((p) => ({ ...p, [key]: ch.starter[lang] ?? "" })); }}>Reset code</Button>
            <div className="ml-auto flex gap-2">
              <Button variant="outline" disabled={busy !== null || locked || !ready} title={ready ? undefined : "Available when the challenge is ready"} onClick={() => doRun(false)}>{busy === "run" ? "Running..." : "Run code"}</Button>
              <Button disabled={busy !== null || locked || !ready} title={ready ? undefined : "Available when the challenge is ready"} onClick={() => doSubmit()}>{busy === "submit" ? "Submitting..." : locked ? "Submitted" : "Submit solution"}</Button>
            </div>
          </div>
          <div className="min-h-0 flex-[3] border-b border-border bg-[#1e1e1e]">
            <Monaco
              height="100%"
              language={monacoLang}
              value={code}
              theme="vs-dark"
              onChange={(v) => { const val = v ?? ""; setCodes((p) => ({ ...p, [key]: val })); if (ch) saveDraft(ch.id, lang, val); }}
              options={{ minimap: { enabled: false }, fontSize: 14, tabSize: 4, insertSpaces: true, autoIndent: "full", formatOnPaste: true, automaticLayout: true, scrollBeyondLastLine: false, readOnly: locked, wordWrap: "on", padding: { top: 10 }, ariaLabel: "Code editor" }}
            />
          </div>
          <div className="flex min-h-0 flex-[2] flex-col bg-card">
            <div className="flex items-center gap-1 border-b border-border px-3 pt-1.5" role="tablist">
              {(["console", "tests"] as const).map((t) => (
                <button key={t} role="tab" aria-selected={out === t} onClick={() => setOut(t)} className={cn("rounded-t-md px-3 py-1 text-sm", out === t ? "border-b-2 border-foreground font-medium" : "text-muted-foreground")}>{t === "console" ? "Console" : `Test results${run && run.kind === "tests" ? ` (${run.passed}/${run.total})` : ""}`}</button>
              ))}
              {run && <span className="ml-auto pb-1 text-xs text-muted-foreground">{run.maxTimeMs} ms · {Math.round(run.maxMemoryKb / 1024)} MB</span>}
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-3 font-mono text-xs">
              {run && <VerdictBanner verdict={run.verdict} passed={run.passed} total={run.total} maxTimeMs={run.maxTimeMs} maxMemoryKb={run.maxMemoryKb} final={Boolean(mySub) && run.kind === "tests" && run.total > (ch?.publicTests.length ?? 0)} />}
              {out === "console" && (
                <>
                  <pre className="whitespace-pre-wrap">{consoleText}</pre>
                  <div className="mt-3 border-t border-border pt-2 font-sans">
                    <label className="text-xs text-muted-foreground" htmlFor="stdin">Custom input (optional)</label>
                    <div className="mt-1 flex gap-2">
                      <textarea id="stdin" rows={2} value={custom} onChange={(e) => setCustom(e.target.value)} className="flex-1 rounded-md border border-border p-2 font-mono text-xs" placeholder="Type input here, then press Run with input" />
                      <Button variant="outline" disabled={busy !== null || locked || !ready} onClick={() => doRun(true)}>Run with input</Button>
                    </div>
                  </div>
                </>
              )}
              {out === "tests" && (!run || !ch ? <p className="font-sans text-muted-foreground">Run your code to see test results.</p> : !run.compile.ok ? <pre className="whitespace-pre-wrap text-blocked">Compilation failed{"\n\n"}{run.compile.output}</pre> : <TestList run={run} ch={ch} />)}
            </div>
            {mySub && <SubmissionBar sub={mySub} />}
          </div>
        </section>
      </div>

      <Dialog open={finish} onOpenChange={setFinish}>
        <DialogContent title="Finish the coding round?">
          <p className="text-sm text-foreground/80">{submittedCount} of {d?.challenges.length ?? 0} challenges are submitted. Challenges you did not submit score zero, and you cannot return to this round.</p>
          <div className="mt-4 flex justify-end gap-2">
            <DialogClose render={<Button variant="outline" />}>Keep working</DialogClose>
            <Button onClick={() => { setFinish(false); void finishRound(); }}>Finish round</Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Pre({ label, text }: { label: string; text: string }) {
  return (
    <div>
      <p className="text-xs text-muted-foreground">{label}</p>
      <pre className="mt-0.5 overflow-x-auto rounded-md border border-border bg-background p-2 font-mono text-xs">{text}</pre>
    </div>
  );
}

function TestList({ run, ch }: { run: Run; ch: Challenge }) {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <ul className="space-y-1 font-sans text-sm">
      {run.results.map((r) => {
        const t = r.public ? ch.publicTests[r.index] : undefined;
        return (
          <li key={r.index} className="rounded-md border border-border">
            <button className="flex w-full items-center gap-2 px-3 py-1.5 text-left" onClick={() => setOpen(open === r.index ? null : r.index)} aria-expanded={open === r.index}>
              <span className={cn("flex h-4 w-4 items-center justify-center rounded-full text-[10px] text-white", r.passed ? "bg-verified" : "bg-blocked")} aria-hidden>{r.passed ? "✓" : "✗"}</span>
              <span>{r.public ? `Test ${r.index + 1}` : `Hidden test ${r.index - ch.publicTests.length + 1}`}</span>
              <span className="text-xs text-muted-foreground">{r.passed ? "Passed" : r.status === "ok" ? "Wrong Answer" : (STATUS_TEXT[r.status] ?? "Failed")}</span>
              <span className="ml-auto text-xs text-muted-foreground">{r.timeMs} ms · {Math.round(r.memoryKb / 1024)} MB</span>
            </button>
            {open === r.index && (
              <div className="space-y-1 border-t border-border p-3">
                {r.public && t ? (<><Pre label="Input" text={t.input} /><Pre label="Expected" text={t.expected} /><Pre label="Your output" text={r.actual || r.stdout || "(empty)"} />{r.stderr && <Pre label="Error output" text={r.stderr} />}</>) : <p className="text-xs text-muted-foreground">Hidden tests show only whether they passed.</p>}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function SubmissionBar({ sub }: { sub: Sub }) {
  const pending = sub.evaluation?.status === "pending";
  return (
    <div className="border-t border-border bg-background px-3 py-2 text-xs" role="status">
      <b>Final submission:</b> {sub.passed}/{sub.total} tests passed (visible and hidden). {pending ? "AI review in progress..." : sub.evaluation?.status === "failed" ? "AI review unavailable; your score uses test results only." : sub.score ? `Score ${Math.round(sub.score.total)}%.` : ""}
    </div>
  );
}

// ------------------------------------------------------------------ results

function Results({ session }: { session: SessionView }) {
  const router = useRouter();
  const res = useQuery({
    queryKey: ["aimock", "coding-result", session.id],
    queryFn: () => api<{ ready: boolean; result: RoundResult | null }>(`/aimock/sessions/${session.id}/coding/result`),
    refetchInterval: (q) => (q.state.data?.ready ? false : 2500),
  });
  const r = res.data?.result;
  const cutoff = 40;
  const items = useMemo(() => r?.items ?? [], [r]);
  return (
    <div className="mx-auto max-w-3xl space-y-4 p-4 md:p-8">
      <div>
        <Link href={`/student/practice/${session.id}`} className="text-xs text-progress underline underline-offset-2">Back to overview</Link>
        <h1 className="mt-1 text-2xl font-semibold">Round 2 · Your results</h1>
      </div>
      {!r ? <Loader title="Reviewing your code" sub="The AI reviewer is checking your submissions against the executed test results." /> : (
        <>
          <Card>
            <CardContent className="flex flex-wrap items-center gap-6">
              <ScoreRing value={r.percent} label="Score" size={112} />
              <dl className="grid flex-1 grid-cols-3 gap-4 text-sm">
                <div><dt className="text-xs text-muted-foreground">Submitted</dt><dd className="font-display text-xl font-semibold">{r.submitted}/{r.challenges}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Tests passed</dt><dd className="font-display text-xl font-semibold">{r.passed}/{r.total}</dd></div>
              </dl>
            </CardContent>
          </Card>
          <Notice tone={r.percent >= cutoff ? "green" : "amber"} title={r.percent >= cutoff ? "You would have moved on to the interview" : "You would not have moved on to the interview"}>
            A simulated process might use a {cutoff}% cut-off here. For practice you can continue anyway; nothing here affects your real placement eligibility.
          </Notice>
          {items.map((it) => (
            <Card key={it.challengeId}>
              <CardContent className="space-y-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="font-sans text-base font-semibold">{it.title}</h2>
                  <span className="text-sm text-muted-foreground">{it.submitted ? `${it.passed}/${it.total} tests · ${Math.round(it.score.total)}%` : "Not submitted: scored 0"}</span>
                </div>
                {it.submitted && (
                  <>
                    <div className="grid gap-2 text-sm sm:grid-cols-2">
                      {([["Functional correctness (executed tests)", it.score.functional, it.score.weights.functional], ["Algorithm efficiency", it.score.dims.efficiency, it.score.weights.efficiency], ["Code quality", it.score.dims.quality, it.score.weights.quality], ["Edge-case handling", it.score.dims.edgeCases, it.score.weights.edgeCases], ["Best practices", it.score.dims.bestPractices, it.score.weights.bestPractices]] as const).map(([k, v, w]) => (
                        <div key={k}><div className="flex justify-between text-xs"><span>{k}</span><span className="text-muted-foreground">{Math.round(v)}% · weight {w}%</span></div><Bar value={v} tone={toneFor(v)} className="mt-1" /></div>
                      ))}
                    </div>
                    {it.score.capped && <p className="text-xs text-muted-foreground">AI-assessed dimensions are capped by how many tests passed, so well-written code that fails tests cannot score high.</p>}
                    {it.evaluation?.status === "ready" && it.evaluation.data ? (
                      <div className="space-y-2 rounded-lg bg-background p-3 text-sm">
                        <p>{it.evaluation.data.summary}</p>
                        <p className="text-xs text-muted-foreground">Observed: time {it.evaluation.data.observedTimeComplexity}, space {it.evaluation.data.observedSpaceComplexity}. Expected: time {it.expected.time}, space {it.expected.space}.</p>
                        {!!it.evaluation.data.mistakes.length && <div><b>Mistakes</b><ul className="list-disc pl-5">{it.evaluation.data.mistakes.map((m) => <li key={m}>{m}</li>)}</ul></div>}
                        {!!it.evaluation.data.potentialBugs.length && <div><b>Potential bugs</b><ul className="list-disc pl-5">{it.evaluation.data.potentialBugs.map((m) => <li key={m}>{m}</li>)}</ul></div>}
                        {!!it.evaluation.data.improvements.length && <div><b>Suggested improvements</b><ul className="list-disc pl-5">{it.evaluation.data.improvements.map((m) => <li key={m}>{m}</li>)}</ul></div>}
                        <p className="text-xs text-muted-foreground">AI-generated review. Pass/fail comes only from executing your code.</p>
                      </div>
                    ) : it.evaluation?.status === "failed" ? <p className="text-xs text-muted-foreground">The AI review was unavailable. Your score uses executed tests only.</p> : null}
                  </>
                )}
              </CardContent>
            </Card>
          ))}
        </>
      )}
      <div className="pb-6">
        {session.state === "CODING_COMPLETED" ? <Button disabled={!r} onClick={() => router.push(`/student/practice/${session.id}/lobby`)}>Continue to Round 3</Button> : <Button asChild variant="outline"><Link href={`/student/practice/${session.id}`}>Back to overview</Link></Button>}
      </div>
    </div>
  );
}
