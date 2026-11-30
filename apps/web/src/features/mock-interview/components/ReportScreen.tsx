"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api } from "@/lib/api";
import { errorText, fmtClock, pct, ROUND_TITLES } from "@/features/mock-interview/format";
import { useSession } from "@/features/mock-interview/hooks/useSession";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Loader } from "@/components/shared/Loader";
import { Table, Td, Th } from "@/components/ui/table";
import { useToast } from "@/components/providers";
import { Bar, Notice, ScoreRing, Skeleton, toneFor } from "@/features/mock-interview/components/bits";
import { cn } from "@/lib/utils";
import { useEffect } from "react";
import { RecordingPlayer } from "./RecordingPlayer";
import { RubricBreakdown } from "./RubricBreakdown";
import { useRecordingStatus } from "../services/recordingUploader";

/* eslint-disable @typescript-eslint/no-explicit-any */
type R = any;

/** True when this browser tab ended the interview itself (set by the room's End button). */
function endedHere(id: string): boolean {
  try {
    return sessionStorage.getItem(`aimock:ending:${id}`) === "1";
  } catch {
    return false;
  }
}

export function ReportScreen() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const sess = useSession(id);
  const s = sess.data;
  const report = useQuery({
    queryKey: ["aimock", "report", id],
    queryFn: () => api<{ report: R }>(`/aimock/sessions/${id}/report`),
    enabled: s?.state === "COMPLETED",
    retry: (n, e) => !(e instanceof ApiError && e.status === 409) && n < 2,
  });
  const retry = useMutation({ mutationFn: () => api(`/aimock/sessions/${id}/resume`, { body: {} }), onSuccess: () => qc.invalidateQueries({ queryKey: ["aimock"] }), onError: (e) => toast(errorText(e)) });
  const delTranscript = useMutation({
    mutationFn: () => api(`/aimock/sessions/${id}/interview/transcript`, { method: "DELETE" }),
    onSuccess: () => {
      toast("Transcript deleted. Scores are kept.", "success");
      qc.invalidateQueries({ queryKey: ["aimock"] });
    },
    onError: (e) => toast(errorText(e)),
  });

  // The audio upload runs outside React and continues while this page is open; show where it is and refresh once it is saved.
  const rec = useRecordingStatus(id);
  const savingRecording = rec.status === "saving" || rec.status === "failed";
  const refetchReport = report.refetch;
  useEffect(() => {
    if (rec.status === "saved") void refetchReport();
  }, [rec.status, refetchReport]);

  // End navigates here at once. If the interview is still open (the end messages were lost), say End again and wait for the report.
  const closing = s?.state === "INTERVIEW_IN_PROGRESS" && endedHere(id);
  const refetchSession = sess.refetch;
  useEffect(() => {
    if (!closing) return;
    void api(`/aimock/sessions/${id}/interview/end`, { body: {} }).catch(() => undefined);
    const t = setInterval(() => void refetchSession(), 1500);
    return () => clearInterval(t);
  }, [closing, id, refetchSession]);

  if (!s) return <Skeleton className="h-64" />;
  if (closing) return <Loader title="Finishing your interview" sub="Saving the conversation and starting your report." />;
  if (s.state === "FAILED" && s.failedFrom === "EVALUATING")
    return <Notice tone="red" title="The report could not be prepared" action={<Button disabled={retry.isPending} onClick={() => retry.mutate()}>Try again</Button>}>{s.error}</Notice>;
  if (["INTERVIEW_COMPLETED", "EVALUATING"].includes(s.state))
    return <><Loader title="Preparing your report" sub="An independent evaluator is reading the interview transcript, checking its evidence against what you actually said, and building your improvement plan. This takes under a minute or two." />
      <div className="mx-auto mt-3 max-w-md text-center"><RecordingPlayer sessionId={id} available={false} /></div></>;
  if (s.state !== "COMPLETED")
    return <Notice title="The report is not ready">It is created after all three rounds. <Link className="underline" href={`/student/practice/${id}`}>Back to the overview</Link></Notice>;
  const r = report.data?.report;
  if (!r) return <Skeleton className="h-96" />;

  const q = r.qualification;
  const rounds = r.summary.rounds as { aptitude: number | null; coding: number | null; interview: number | null };
  const w = r.scoring.overallWeights as Record<string, number>;
  const cut = r.scoring.cutoffs as Record<string, number>;
  const ev = r.interview.evaluation;

  return (
    <div className="space-y-6">
      <header className="relative overflow-hidden rounded-2xl border border-sidebar-border bg-sidebar p-6 text-sidebar-foreground md:p-8">
        <div className="bg-grid-dark pointer-events-none absolute inset-0" />
        <div className="pointer-events-none absolute -right-16 -top-20 size-64 rounded-full bg-primary/30 blur-3xl" />
        <div className="relative">
          <Link href="/student/practice" className="text-xs text-white/50 underline-offset-2 hover:text-white hover:underline">AI Mock Interview</Link>
          <p className="metric mt-3 text-xs uppercase tracking-[0.18em] text-white/50">Evaluation report</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight text-white md:text-4xl">Performance report</h1>
          <p className="mt-2 text-sm text-sidebar-muted">
            {r.config.role} · <span className="capitalize">{r.config.difficulty}</span> · <span className="metric">{new Date(r.generatedAt).toLocaleDateString()}</span>
          </p>
        </div>
      </header>

      <Card>
        <CardContent className="space-y-5">
          <div className="flex flex-wrap items-center gap-8">
            <div className="flex gap-5">
              <ScoreRing value={r.summary.overall} size={120} label="Overall" />
              <ScoreRing value={r.summary.readiness} size={120} label="Readiness" />
            </div>
            <div className="min-w-[16rem] flex-1 space-y-3">
              <div className="flex items-center gap-2">
                <Badge variant={q.status === "would_qualify" ? "verified" : q.status === "would_not_qualify" ? "attention" : "unverified"}>{q.status === "would_qualify" ? "Would have qualified" : q.status === "would_not_qualify" ? "Would not have qualified" : "Incomplete"}</Badge>
                <span className="text-xs text-muted-foreground">Simulated outcome</span>
              </div>
              <p className="text-sm text-foreground/80">{q.note}</p>
              <p className="text-xs text-muted-foreground">Readiness is overall pulled toward your weakest round: 70% overall + 30% lowest round.</p>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            {(["aptitude", "coding", "interview"] as const).map((k, i) => (
              <div key={k} className="rounded-lg border border-border p-3">
                <div className="flex items-baseline justify-between"><span className="text-xs text-muted-foreground">Round {i + 1} · {ROUND_TITLES[i]}</span><span className="text-xs text-muted-foreground">weight {Math.round((w[k] ?? 0) * 100)}%</span></div>
                <p className="mt-1 font-display text-2xl font-semibold">{pct(rounds[k])}</p>
                {rounds[k] !== null && <Bar value={rounds[k] as number} tone={toneFor(rounds[k] as number)} className="mt-1.5" />}
                <p className="mt-1.5 text-xs text-muted-foreground">{q.rounds[k] === "pass" ? `Above the simulated ${cut[k]}% cut-off` : q.rounds[k] === "fail" ? `Below the simulated ${cut[k]}% cut-off` : "Not scored"}</p>
              </div>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">Weights are {Math.round((r.scoring.configuredWeights.aptitude) * 100)} / {Math.round(r.scoring.configuredWeights.coding * 100)} / {Math.round(r.scoring.configuredWeights.interview * 100)} for aptitude / coding / interview. If a round has no score, the others are re-weighted rather than guessed.</p>
        </CardContent>
      </Card>

      {r.rubric?.length > 0 && (
        <Card>
          <CardContent className="space-y-3">
            <h2 className="font-sans text-sm font-semibold">Interview rubric</h2>
            <RubricBreakdown rows={r.rubric} />
            <RecordingPlayer sessionId={id} available={Boolean(r.recording?.available)} bytes={r.recording?.bytes} />
          </CardContent>
        </Card>
      )}
      {!r.rubric?.length && (r.recording?.available || savingRecording) && <Card><CardContent><RecordingPlayer sessionId={id} available={Boolean(r.recording?.available)} bytes={r.recording?.bytes} /></CardContent></Card>}

      <section className="grid gap-4 md:grid-cols-2" aria-label="Strengths and weaknesses">
        <Card><CardContent><h2 className="mb-2 font-sans text-sm font-semibold">Strongest skills</h2>{r.summary.strongest.length ? <ul className="list-disc space-y-1 pl-5 text-sm">{r.summary.strongest.map((x: string) => <li key={x}>{x}</li>)}</ul> : <p className="text-sm text-muted-foreground">No area reached 65% yet.</p>}</CardContent></Card>
        <Card><CardContent><h2 className="mb-2 font-sans text-sm font-semibold">Weakest skills</h2>{r.summary.weakest.length ? <ul className="list-disc space-y-1 pl-5 text-sm">{r.summary.weakest.map((x: string) => <li key={x}>{x}</li>)}</ul> : <p className="text-sm text-muted-foreground">Nothing fell below 55%.</p>}</CardContent></Card>
      </section>

      <Card>
        <CardContent>
          <h2 className="mb-3 font-sans text-sm font-semibold">Technical competency breakdown</h2>
          {r.competencies.length ? (
            <ul className="space-y-2.5">
              {r.competencies.map((c: any, i: number) => (
                <li key={i} className="grid grid-cols-[minmax(0,12rem)_1fr_auto] items-center gap-3 text-sm">
                  <span className="truncate" title={c.name}>{c.name}<span className="ml-1.5 text-[11px] text-muted-foreground">{c.source}</span></span>
                  <Bar value={c.percent} tone={toneFor(c.percent)} />
                  <span className="w-10 text-right tabular-nums text-xs">{c.percent}%</span>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-muted-foreground">Not enough scored evidence to break down.</p>}
        </CardContent>
      </Card>

      {r.improvement && <Improvement imp={r.improvement} id={id} />}
      {!!r.nextPractice?.length && (
        <Card>
          <CardContent>
            <h2 className="mb-2 font-sans text-sm font-semibold">Practise next</h2>
            <ul className="flex flex-wrap gap-2" aria-label="Recommended next practice topics">{r.nextPractice.map((t: string) => <li key={t} className="rounded-full border border-border bg-background px-3 py-1 text-sm">{t}</li>)}</ul>
          </CardContent>
        </Card>
      )}

      <Section title="Round 1 · Aptitude assessment">
        {r.aptitude ? (
          <div className="space-y-3 text-sm">
            <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">{[["Questions", r.aptitude.total], ["Correct", r.aptitude.correct], ["Incorrect", r.aptitude.incorrect], ["Unattempted", r.aptitude.unattempted], ["Accuracy", pct(r.aptitude.accuracy)], ["Time used", fmtClock(r.aptitude.timing.usedSec)]].map(([k, v]) => <div key={String(k)}><p className="text-xs text-muted-foreground">{k}</p><p className="font-display text-xl font-semibold">{v}</p></div>)}</div>
            <Table><thead><tr><Th>Topic</Th><Th>Correct</Th><Th className="w-1/2">Score</Th></tr></thead><tbody>{Object.entries(r.aptitude.byTopic).map(([k, v]: [string, any]) => { const p = v.marksTotal ? (v.marks / v.marksTotal) * 100 : 0; return <tr key={k}><Td>{k}</Td><Td>{v.correct}/{v.total}</Td><Td><Bar value={p} tone={toneFor(p)} /></Td></tr>; })}</tbody></Table>
            {r.aptitude.analysis && <p className="rounded-lg bg-background p-3">{r.aptitude.analysis.summary} <span className="text-muted-foreground">{r.aptitude.analysis.reasoning}</span></p>}
            <Link className="text-progress underline underline-offset-2" href={`/student/practice/${id}/aptitude`}>Review every question with explanations</Link>
          </div>
        ) : <p className="text-sm text-muted-foreground">Not taken.</p>}
      </Section>

      <Section title="Round 2 · Machine coding test">
        {r.coding?.items?.length ? (
          <div className="space-y-4 text-sm">
            {r.coding.items.map((it: any) => (
              <div key={it.challengeId} className="space-y-2 rounded-lg border border-border p-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2"><b>{it.title}</b><span className="text-muted-foreground">{it.submitted ? `${it.passed} passed · ${it.total - it.passed} failed · ${Math.round(it.score.total)}%` : "Not submitted"}</span></div>
                {it.evaluation?.status === "ready" && (
                  <>
                    <p>{it.evaluation.data.summary}</p>
                    <p className="text-xs text-muted-foreground">Complexity: observed time {it.evaluation.data.observedTimeComplexity}, space {it.evaluation.data.observedSpaceComplexity}; expected time {it.expected.time}, space {it.expected.space}.</p>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <List title="Mistakes" items={it.evaluation.data.mistakes} />
                      <List title="Suggested improvements" items={it.evaluation.data.improvements} />
                    </div>
                  </>
                )}
              </div>
            ))}
            <p className="text-xs text-muted-foreground">Test results come from executing your code in a sandbox; the AI review explains and grades quality but cannot override them.</p>
          </div>
        ) : <p className="text-sm text-muted-foreground">{r.coding?.skipped ? "Skipped: no code runner was available, so this round has no score and the other rounds were re-weighted." : "Not taken."}</p>}
      </Section>

      <Section title="Round 3 · AI interview">
        <div className="space-y-4 text-sm">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[["Duration", r.interview.durationSec ? fmtClock(r.interview.durationSec) : "-"], ["Questions asked", r.interview.questionsAsked], ["Your answers", r.interview.answersGiven], ["Transcript reliability", ev?.transcriptReliability ?? "-"]].map(([k, v]) => <div key={String(k)}><p className="text-xs text-muted-foreground">{k}</p><p className="font-display text-xl font-semibold capitalize">{v}</p></div>)}
          </div>
          {ev?.insufficient ? <Notice tone="amber" title="Not enough to evaluate">{ev.reason}</Notice> : ev && (
            <>
              <div>
                <h3 className="mb-2 font-sans text-xs font-semibold uppercase tracking-wide text-muted-foreground">Category scores (with evidence from your answers)</h3>
                <ul className="space-y-3">
                  {ev.categories.map((c: any) => (
                    <li key={c.category} className="rounded-lg border border-border p-3">
                      <div className="flex items-center justify-between"><b>{LABEL[c.category] ?? c.category}</b>{c.score === null ? <Badge>Insufficient evidence</Badge> : <span className="tabular-nums">{c.score}/10</span>}</div>
                      <p className="mt-1 text-muted-foreground">{c.summary}</p>
                      {c.evidence.map((e: any, i: number) => <p key={i} className="mt-1 border-l-2 border-border pl-3 text-xs"><span className="italic">“{e.quote}”</span> <span className="text-muted-foreground">— {e.note}</span></p>)}
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-xs text-muted-foreground">Every quote above was checked against your stored transcript. Accent, appearance, background noise and speech-recognition errors are not scored.</p>
              </div>
              {!!ev.questions.length && (
                <div>
                  <h3 className="mb-2 font-sans text-xs font-semibold uppercase tracking-wide text-muted-foreground">Question by question</h3>
                  <ul className="space-y-3">
                    {ev.questions.map((x: any, i: number) => (
                      <li key={i} className="rounded-lg border border-border p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2"><b>{x.question}</b><Badge variant={x.verdict === "strong" ? "verified" : x.verdict === "adequate" ? "progress" : x.verdict === "weak" ? "attention" : "unverified"}>{x.verdict}{x.score !== null ? ` · ${x.score}/10` : ""}</Badge></div>
                        <p className="mt-1"><span className="text-muted-foreground">You said: </span>{x.answerSummary}</p>
                        <p className="mt-1">{x.feedback}</p>
                        {x.good && <p className="mt-1 text-xs"><b className="text-verified">Good: </b>{x.good}</p>}
                        {x.missing && <p className="mt-1 text-xs"><b className="text-blocked">Missing: </b>{x.missing}</p>}
                        {x.improvedAnswer && <p className="mt-2 rounded-md bg-verified-soft p-2 text-xs"><b>A stronger answer: </b>{x.improvedAnswer}</p>}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <div className="grid gap-4 sm:grid-cols-2">
                <List title="Strong answers" items={ev.strongAnswers} />
                <List title="Weak answers" items={ev.weakAnswers} />
                <List title="Missed technical concepts" items={ev.missedConcepts} />
                <List title="Recommendations" items={ev.recommendations} />
              </div>
              <p><b>Technical feedback. </b>{ev.technicalFeedback}</p>
              <p><b>Communication feedback. </b>{ev.communicationFeedback}</p>
            </>
          )}
          {r.interview.latency?.turns > 0 && <p className="text-xs text-muted-foreground">Measured response delay in this session: median {r.interview.latency.clientMedianMs !== null ? `${(r.interview.latency.clientMedianMs / 1000).toFixed(1)} s` : "n/a"} from the end of your speech to the interviewer&apos;s first audible words ({r.interview.latency.turns} turns).</p>}
          {r.interview.transcriptStored && (
            <div className="flex flex-wrap items-center gap-3 border-t border-border pt-3">
              <span className="text-xs text-muted-foreground">Your transcript is stored for this report. No audio or video was ever stored.</span>
              <Button variant="outline" disabled={delTranscript.isPending} onClick={() => confirm("Delete the stored transcript? Quotes and answer summaries in this report will be removed. Scores stay.") && delTranscript.mutate()}>Delete transcript</Button>
            </div>
          )}
        </div>
      </Section>

      <p className="text-xs text-muted-foreground">{r.notice}</p>
      <div className="flex flex-wrap gap-2 pb-8">
        <Button onClick={() => router.push("/student/practice")}>Back to dashboard</Button>
        <Button asChild variant="outline"><Link href="/student/roadmap">Open my roadmap</Link></Button>
      </div>
    </div>
  );
}

const LABEL: Record<string, string> = { technicalKnowledge: "Technical knowledge", conceptualUnderstanding: "Conceptual understanding", projectUnderstanding: "Project understanding", problemSolving: "Problem-solving ability", answerRelevance: "Answer relevance", reasoningQuality: "Reasoning quality", communicationClarity: "Communication clarity", practicalEngineering: "Practical engineering knowledge", behavioural: "Behavioural competencies" };

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card>
      <CardContent>
        <h2 className="mb-3 font-sans text-base font-semibold">{title}</h2>
        {children}
      </CardContent>
    </Card>
  );
}

function List({ title, items }: { title: string; items: string[] }) {
  if (!items?.length) return null;
  return (
    <div>
      <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</p>
      <ul className="list-disc space-y-1 pl-5">{items.map((x, i) => <li key={i}>{x}</li>)}</ul>
    </div>
  );
}

function Improvement({ imp, id }: { imp: R; id: string }) {
  return (
    <Card className="border-verified/40">
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-sans text-base font-semibold">Your improvement plan</h2>
          <span className="text-xs text-muted-foreground">{imp.source === "ai" ? "AI-written from your measured results" : `Built from your weakest measured areas${imp.reason ? ` (${imp.reason})` : ""}`}</span>
        </div>
        <p className="text-sm">{imp.summary}</p>
        <div className="grid gap-4 text-sm sm:grid-cols-2">
          <List title="Topics to revise" items={imp.topicsToRevise} />
          <List title="Coding problems to practise" items={imp.codingProblemsToPractise} />
          <List title="Concepts to learn" items={imp.conceptsToLearn} />
          <List title="Project improvements" items={imp.projectImprovements} />
          <List title="Communication exercises" items={imp.communicationExercises} />
        </div>
        {!!imp.resources?.length && (
          <div>
            <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Learning resources</p>
            <ul className="space-y-1 text-sm">{imp.resources.map((x: any) => <li key={x.url}><a className="text-progress underline underline-offset-2" href={x.url} target="_blank" rel="noreferrer noopener">{x.title}</a> <span className="text-xs text-muted-foreground">{x.provider}{x.verified ? "" : " · search link"}</span></li>)}</ul>
          </div>
        )}
        <div className={cn("flex flex-wrap items-center justify-between gap-3 rounded-lg bg-verified-soft p-3 text-sm")}>
          <span>{imp.nextMockNote} <span className="text-muted-foreground">These items were also added to your roadmap without changing your progress there.</span></span>
          <Button asChild><Link href="/student/practice" onClick={() => void id}>Start next mock interview</Link></Button>
        </div>
      </CardContent>
    </Card>
  );
}
