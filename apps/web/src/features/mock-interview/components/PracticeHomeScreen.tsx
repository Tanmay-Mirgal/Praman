"use client";
import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { type Dashboard, type Meta, type SessionView } from "@/features/mock-interview/schemas/types";
import { pct, ROUND_TITLES } from "@/features/mock-interview/format";
import { fmtDate } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/shared/EmptyState";
import { Table, Td, Th } from "@/components/ui/table";
import { Notice, ScoreRing, Skeleton, Trend } from "@/features/mock-interview/components/bits";
import { NewInterviewDialog } from "@/features/mock-interview/components/NewInterview";
import { RoundSteps, nextHref } from "@/features/mock-interview/components/Steps";

export function PracticeHomeScreen() {
  const [open, setOpen] = useState(false);
  const meta = useQuery({ queryKey: ["aimock", "meta"], queryFn: () => api<Meta>("/aimock/meta"), staleTime: 60_000 });
  const dash = useQuery({ queryKey: ["aimock", "dashboard"], queryFn: () => api<Dashboard>("/aimock/dashboard"), refetchInterval: (q) => (q.state.data?.active && ["GENERATING_APTITUDE", "GENERATING_CODING_TEST", "EVALUATING", "INTERVIEW_COMPLETED"].includes(q.state.data.active.state) ? 2000 : false) });
  const d = dash.data;
  const active = d?.active ?? null;
  const svc = meta.data?.services;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold leading-tight">AI Mock Interview</h1>
          <p className="mt-1 max-w-xl text-sm text-claim">Experience a real recruitment process powered by artificial intelligence.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {active && (
            <Button asChild>
              <Link href={`/student/practice/${active.id}`}>Resume interview</Link>
            </Button>
          )}
          <Button variant={active ? "outline" : "default"} onClick={() => setOpen(true)}>Start new mock interview</Button>
          <Button asChild variant="outline">
            <Link href="/student/practice/history">Previous attempts</Link>
          </Button>
        </div>
      </header>

      {svc && (!svc.ai.configured || !svc.codeExecution.configured || (svc.codeExecution.configured && !svc.codeExecution.reachable)) && (
        <Notice tone="amber" title="Some services this module needs are not available yet">
          <ul className="list-disc space-y-0.5 pl-4">
            {!svc.ai.configured && <li>The AI provider is not configured (the server needs NVIDIA_API_KEY). Nothing can be generated until it is.</li>}
            {!svc.codeExecution.configured && <li>The secure code runner is not configured (PISTON_URL or JUDGE0_URL). Round 2 cannot start until it is.</li>}
            {svc.codeExecution.configured && !svc.codeExecution.reachable && <li>The secure code runner is configured but not reachable right now.</li>}
          </ul>
          <p className="mt-1 text-xs text-claim">Your placement officer or administrator can follow docs/AI_MOCK_INTERVIEW.md to set these up.</p>
        </Notice>
      )}

      {dash.isLoading ? (
        <div className="space-y-4" aria-busy>
          <Skeleton className="h-40" />
          <div className="grid gap-4 md:grid-cols-3"><Skeleton className="h-56" /><Skeleton className="h-56" /><Skeleton className="h-56" /></div>
        </div>
      ) : (
        <>
          {active && <ActiveCard s={active} />}

          <section aria-label="The three rounds" className="grid gap-4 md:grid-cols-[1fr_1fr_1.35fr]">
            <RoundCard n={1} title="Aptitude assessment" tag="Round 01" lines={["AI-generated questions", "Quantitative, logical, verbal, data and analytical reasoning", "Time-limited, one question at a time"]} meta={meta.data} kind="aptitude" />
            <RoundCard n={2} title="Machine coding test" tag="Round 02" lines={["AI-generated coding challenges", "Integrated code editor", "Automated tests in a secure sandbox, plus AI code review"]} meta={meta.data} kind="coding" />
            <FlagshipCard meta={meta.data} />
          </section>

          <section aria-label="Your readiness" className="grid gap-4 lg:grid-cols-[1.1fr_1fr]">
            <Card>
              <CardContent className="space-y-5">
                <div className="flex flex-wrap items-center gap-6">
                  <ScoreRing value={d?.stats.readiness ?? null} size={112} label="Readiness" />
                  <dl className="grid flex-1 grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-3">
                    <Fact label="Completed" value={String(d?.stats.completed ?? 0)} />
                    <Fact label="Average score" value={pct(d?.stats.averageOverall)} />
                    <Fact label="Latest attempt" value={d?.recent[0] ? pct(d.recent[0].overall) : "-"} />
                  </dl>
                </div>
                {!d?.stats.completed ? (
                  <EmptyState compact title="No finished mock interviews yet. Your readiness score, strengths and trend appear here after your first full attempt." />
                ) : (
                  <p className="text-xs text-claim">Readiness is your overall score pulled toward your weakest round, because one failed stage ends a real process. It is practice feedback and never affects drive eligibility.</p>
                )}
              </CardContent>
            </Card>
            <Card>
              <CardContent>
                <h2 className="mb-2 font-sans text-sm font-semibold">Performance trend</h2>
                <Trend points={(d?.trend ?? []).filter((t) => t.overall !== null).map((t) => ({ label: fmtDate(t.at), value: t.overall as number }))} />
              </CardContent>
            </Card>
          </section>

          <section aria-label="Strengths and gaps" className="grid gap-4 md:grid-cols-2">
            <Card>
              <CardContent>
                <h2 className="mb-2 font-sans text-sm font-semibold">Strongest skills</h2>
                {d?.stats.strongest.length ? <ul className="space-y-1.5 text-sm">{d.stats.strongest.map((s) => <li key={s.name} className="flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-seal" aria-hidden />{s.name}<span className="ml-auto text-xs text-claim">{s.count === 1 ? "1 attempt" : `${s.count} attempts`}</span></li>)}</ul> : <EmptyState compact title="Shown after a finished attempt." />}
              </CardContent>
            </Card>
            <Card>
              <CardContent>
                <h2 className="mb-2 font-sans text-sm font-semibold">Areas requiring improvement</h2>
                {d?.stats.weakest.length ? <ul className="space-y-1.5 text-sm">{d.stats.weakest.map((s) => <li key={s.name} className="flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-lapse" aria-hidden />{s.name}<span className="ml-auto text-xs text-claim">{s.count === 1 ? "1 attempt" : `${s.count} attempts`}</span></li>)}</ul> : <EmptyState compact title="Shown after a finished attempt." />}
              </CardContent>
            </Card>
          </section>

          <section aria-label="Recent attempts">
            <Card>
              <CardContent>
                <div className="mb-2 flex items-center justify-between">
                  <h2 className="font-sans text-sm font-semibold">Recent attempts</h2>
                  {!!d?.recent.length && <Link href="/student/practice/history" className="text-xs text-evid underline underline-offset-2">All attempts</Link>}
                </div>
                {!d?.recent.length ? (
                  <EmptyState compact title="No attempts yet. Start your first mock interview above." />
                ) : (
                  <Table>
                    <thead><tr><Th>Date</Th><Th>Role</Th><Th>Round 1</Th><Th>Round 2</Th><Th>Round 3</Th><Th>Overall</Th><Th>Simulated outcome</Th><Th><span className="sr-only">Open</span></Th></tr></thead>
                    <tbody>
                      {d.recent.map((r) => (
                        <tr key={r.id}>
                          <Td>{fmtDate(r.completedAt)}</Td>
                          <Td>{r.config.role}<span className="block text-xs text-claim">{r.config.difficulty}</span></Td>
                          <Td>{pct(r.rounds?.aptitude)}</Td>
                          <Td>{pct(r.rounds?.coding)}</Td>
                          <Td>{pct(r.rounds?.interview)}</Td>
                          <Td className="font-medium">{pct(r.overall)}</Td>
                          <Td>{r.qualification === "would_qualify" ? <Badge variant="verified">Would qualify</Badge> : r.qualification === "would_not_qualify" ? <Badge variant="attention">Would not qualify</Badge> : <Badge>Incomplete</Badge>}</Td>
                          <Td><Link className="text-evid underline underline-offset-2" href={`/student/practice/${r.id}/report`}>Report</Link></Td>
                        </tr>
                      ))}
                    </tbody>
                  </Table>
                )}
              </CardContent>
            </Card>
          </section>
        </>
      )}
      <p className="text-xs text-claim">Mock interviews are practice. Scores and the simulated outcome are AI-assisted feedback, never an automated hiring decision, and never change which placement drives you can apply to.</p>
      <NewInterviewDialog open={open} onOpenChange={setOpen} meta={meta.data} hasActive={Boolean(active)} />
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-claim">{label}</dt>
      <dd className="font-display text-2xl font-semibold leading-tight">{value}</dd>
    </div>
  );
}

function ActiveCard({ s }: { s: SessionView }) {
  const busy = ["GENERATING_APTITUDE", "GENERATING_CODING_TEST", "EVALUATING", "INTERVIEW_COMPLETED"].includes(s.state);
  return (
    <Card className="border-seal/40">
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-seal">Current assessment</p>
            <h2 className="font-sans text-lg font-semibold">{s.config.role} <span className="font-normal text-claim">· {s.config.difficulty} · {s.persona.name}</span></h2>
          </div>
          <Button asChild>
            <Link href={nextHref(s)}>{busy ? "Open" : (s.next?.label ?? "Open")}</Link>
          </Button>
        </div>
        <RoundSteps s={s} />
        {s.state === "FAILED" && <Notice tone="red" title="This step failed">{s.error ?? "Something went wrong."} Open the attempt to retry.</Notice>}
      </CardContent>
    </Card>
  );
}

function RoundCard({ n, tag, title, lines, kind, meta }: { n: number; tag: string; title: string; lines: string[]; kind: "aptitude" | "coding"; meta?: Meta }) {
  const std = meta?.lengths.standard;
  const detail = kind === "aptitude" ? (std ? `${std.aptitudeQuestions} questions · ${std.aptitudeMinutes} min` : "") : std ? `${std.codingChallenges} challenges · ${std.codingMinutes} min` : "";
  return (
    <Card>
      <CardContent className="flex h-full flex-col">
        <div className="flex items-center justify-between">
          <span className="font-mono text-xs text-claim">{tag}</span>
          <span className="flex h-7 w-7 items-center justify-center rounded-md bg-claim-soft font-display text-sm font-semibold" aria-hidden>{n}</span>
        </div>
        <h3 className="mt-3 font-sans text-base font-semibold">{title}</h3>
        <ul className="mt-2 flex-1 space-y-1.5 text-sm text-claim">{lines.map((l) => <li key={l} className="flex gap-2"><span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-claim" aria-hidden />{l}</li>)}</ul>
        {detail && <p className="mt-4 border-t border-line pt-3 text-xs text-claim">Standard length: {detail}</p>}
      </CardContent>
    </Card>
  );
}

function FlagshipCard({ meta }: { meta?: Meta }) {
  const std = meta?.lengths.standard;
  return (
    <section className="relative overflow-hidden rounded-xl bg-ink p-5 text-white">
      <div className="pointer-events-none absolute -right-10 -top-10 h-44 w-44 rounded-full bg-seal/30 blur-3xl" aria-hidden />
      <div className="relative flex h-full flex-col">
        <div className="flex items-center justify-between">
          <span className="font-mono text-xs text-white/60">Round 03</span>
          <span className="rounded-full bg-seal px-2.5 py-0.5 text-[11px] font-medium">Flagship</span>
        </div>
        <h3 className="mt-3 font-sans text-lg font-semibold">{ROUND_TITLES[2]}</h3>
        <p className="mt-1 text-sm text-white/70">A live, spoken technical interview with a human-like 3D interviewer who listens to you and reasons about what you actually said.</p>
        <ul className="mt-3 flex-1 space-y-1.5 text-sm text-white/80">
          {["Real-time voice conversation, with interruption", "Follow-up questions that adapt to your answers", "Based on your resume, projects and selected repositories", "Immersive full-screen interview room"].map((l) => (
            <li key={l} className="flex gap-2"><span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-seal" aria-hidden />{l}</li>
          ))}
        </ul>
        {std && <p className="mt-4 border-t border-white/15 pt-3 text-xs text-white/60">Standard length: {std.interviewMinutes} min conversation. Needs a microphone; camera optional.</p>}
      </div>
    </section>
  );
}

