"use client";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, BarChart3, BadgeCheck, Briefcase, CalendarClock, FileText, Plus, Users } from "lucide-react";
import { api } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/shared/EmptyState";
import { Loading } from "@/components/shared/Loader";
import { PageHeader } from "@/components/shared/PageHeader";
import { StatCard } from "@/components/shared/StatCard";
import { fmtDay } from "@/components/wizard";

interface Dash {
  activeDrives: { count: number; source: string; items: Array<{ id: string; company: string; roleTitle: string; deadline: string | null }> };
  needsAttention: { awaitingShortlist: number; needsConfirmation: number; source: string; perDrive: Array<{ driveId: string; company: string; applications: number }> };
  interviewsToSchedule: { count: number; scheduled: number; source: string };
  cohortProgress: { students: number; withRoadmap: number; averagePercent: number | null; completedAny: number; source: string };
  skillDemand: { sampleSize: number; source: string; skills: Array<{ skill: string; drives: number; sample: string[] }> };
}

interface Readiness {
  students: number;
  drives: number;
  skills: Array<{ skill: string; drives: number; verified: number; evidence: number; self: number; missing: number; unprovenCount: number }>;
  training: Array<{ skill: string; drives: number; students: Array<{ id: string; name: string; state: "missing" | "self_declared" }> }>;
}

function Heatmap({ r }: { r: Readiness }) {
  const total = Math.max(1, r.students);
  const seg = (n: number, cls: string, label: string) => (n ? <div className={`${cls} h-full`} style={{ width: `${(n / total) * 100}%` }} title={`${n} ${label}`} /> : null);
  return (
    <Card className="h-full">
      <CardHeader>
        <CardTitle>Batch readiness</CardTitle>
        <CardDescription>For each skill employers ask for, how many of your {r.students} students can prove it.</CardDescription>
        <p className="mt-2 flex flex-wrap gap-3 text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5"><i className="size-2 rounded-full bg-verified" />Verified</span>
          <span className="flex items-center gap-1.5"><i className="size-2 rounded-full bg-project" />Project-backed</span>
          <span className="flex items-center gap-1.5"><i className="size-2 rounded-full bg-unverified" />Claimed</span>
          <span className="flex items-center gap-1.5"><i className="size-2 rounded-full bg-border" />Missing</span>
        </p>
      </CardHeader>
      <CardContent>
        {r.skills.length === 0 ? (
          <EmptyState compact title="Publish a drive to see which skills your batch is missing." />
        ) : (
          <ul className="space-y-3.5 text-sm">
            {r.skills.map((s) => (
              <li key={s.skill}>
                <div className="flex items-baseline justify-between gap-2">
                  <b className="font-medium">{s.skill}</b>
                  <span className="text-xs text-muted-foreground">
                    <span className="metric">{s.verified + s.evidence}</span> of <span className="metric">{r.students}</span> proven · asked by <span className="metric">{s.drives}</span> of <span className="metric">{r.drives}</span> drives
                  </span>
                </div>
                <div className="mt-1.5 flex h-2.5 overflow-hidden rounded-full bg-secondary">
                  {seg(s.verified, "bg-verified", "verified")}
                  {seg(s.evidence, "bg-project", "with evidence")}
                  {seg(s.self, "bg-unverified/60", "self-declared")}
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function Training({ r }: { r: Readiness }) {
  return (
    <Card className="h-full">
      <CardHeader>
        <CardTitle>Workshops to run</CardTitle>
        <CardDescription>Students who cannot yet prove the same in-demand skill, grouped so one workshop covers them.</CardDescription>
      </CardHeader>
      <CardContent>
        {r.training.length === 0 ? (
          <EmptyState compact title="No shared gaps right now." />
        ) : (
          <ul className="space-y-2.5 text-sm">
            {r.training.map((g) => (
              <li key={g.skill} className="rounded-xl border bg-surface p-3">
                <div className="flex items-center justify-between gap-2">
                  <b className="font-medium">{g.skill} workshop</b>
                  <Badge variant="attention" className="metric">
                    {g.students.length} students
                  </Badge>
                </div>
                <p className="mt-1.5 flex flex-wrap gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                  {g.students.slice(0, 6).map((st) => (
                    <Link key={st.id} className="underline-offset-2 hover:text-foreground hover:underline" href={`/officer/students/${st.id}`}>
                      {st.name}
                    </Link>
                  ))}
                  {g.students.length > 6 && <span>+{g.students.length - 6} more</span>}
                </p>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

const QUICK = [
  { href: "/officer/drives/new", label: "Create a drive", icon: Plus },
  { href: "/officer/reports", label: "Placement reports", icon: FileText },
  { href: "/officer/analytics", label: "Analytics", icon: BarChart3 },
  { href: "/officer/signoffs", label: "Sign-off queue", icon: BadgeCheck },
  { href: "/officer/students", label: "All students", icon: Users },
];

export function OfficerOverviewScreen() {
  const q = useQuery({ queryKey: ["officer-dash"], queryFn: () => api<Dash>("/officer/dashboard") });
  const ready = useQuery({ queryKey: ["officer-readiness"], queryFn: () => api<Readiness>("/officer/readiness") });
  if (!q.data) return <Loading />;
  const d = q.data;
  const first = d.needsAttention.perDrive[0];
  const pct = d.cohortProgress.averagePercent;
  return (
    <>
      <PageHeader title="Placement overview" hint="Every number comes from your college's records. The line under each one says where it comes from." />

      <div className="grid gap-4 lg:grid-cols-12">
        {/* Hero: the one thing to do next, in the biggest type on the page. */}
        <section className="relative flex flex-col justify-between gap-8 overflow-hidden rounded-2xl border border-sidebar-border bg-sidebar p-6 text-sidebar-foreground md:p-8 lg:col-span-8">
          <div className="bg-grid-dark pointer-events-none absolute inset-0" />
          <div className="pointer-events-none absolute -right-20 -top-24 size-72 rounded-full bg-primary/30 blur-3xl" />
          <div className="relative flex items-start justify-between gap-6">
            <div>
              <p className="metric text-xs uppercase tracking-[0.18em] text-white/50">Your next action</p>
              <p className="mt-3 max-w-lg text-2xl font-semibold leading-tight tracking-tight text-white md:text-3xl">
                {first ? (
                  <>
                    <span className="metric">{first.applications}</span> {first.applications === 1 ? "application" : "applications"} to {first.company} {first.applications === 1 ? "is" : "are"} waiting for a shortlist.
                  </>
                ) : (
                  "No applications are waiting. Publish a drive to get started."
                )}
              </p>
            </div>
            <span className="metric hidden text-7xl font-medium leading-none tracking-tighter text-white/10 md:block" aria-hidden="true">
              {String(d.needsAttention.awaitingShortlist).padStart(2, "0")}
            </span>
          </div>
          <div className="relative flex flex-wrap items-center gap-3">
            <Button asChild size="lg" className="bg-white text-sidebar hover:bg-white/90">
              <Link href={first ? `/officer/drives/${first.driveId}` : "/officer/drives/new"}>
                {first ? "Generate shortlist" : "Create a drive"}
                <ArrowRight aria-hidden />
              </Link>
            </Button>
            <Button asChild size="lg" variant="ghost" className="text-white hover:bg-white/10">
              <Link href="/officer/drives">All drives</Link>
            </Button>
          </div>
        </section>

        {/* Cohort roadmap progress as a ring. */}
        <Card className="lg:col-span-4">
          <CardHeader>
            <CardTitle>Cohort roadmap progress</CardTitle>
            <CardDescription>
              <span className="metric">{d.cohortProgress.withRoadmap}</span> of <span className="metric">{d.cohortProgress.students}</span> students have a roadmap
            </CardDescription>
          </CardHeader>
          <CardContent className="flex items-center gap-5">
            <div className="relative size-28 shrink-0" role="img" aria-label={pct === null ? "No roadmap progress yet" : `${pct}% average progress`}>
              <svg viewBox="0 0 80 80" className="size-full -rotate-90">
                <circle cx="40" cy="40" r="34" fill="none" strokeWidth="7" className="stroke-secondary" />
                <circle cx="40" cy="40" r="34" fill="none" strokeWidth="7" strokeLinecap="round" strokeDasharray={2 * Math.PI * 34} strokeDashoffset={2 * Math.PI * 34 * (1 - (pct ?? 0) / 100)} className="stroke-verified" />
              </svg>
              <span className="metric absolute inset-0 flex items-center justify-center text-2xl font-medium">{pct === null ? "-" : `${pct}%`}</span>
            </div>
            <div className="space-y-1 text-sm">
              <p className="text-muted-foreground">
                <span className="metric text-foreground">{d.cohortProgress.completedAny}</span> finished at least one step
              </p>
              <p className="text-xs text-muted-foreground">{d.cohortProgress.source}</p>
            </div>
          </CardContent>
        </Card>

        <div className="lg:col-span-4">
          <StatCard icon={Briefcase} tone="progress" label="Active drives" value={d.activeDrives.count} hint={d.activeDrives.source} className="h-full" />
        </div>
        <div className="lg:col-span-4">
          <StatCard icon={BadgeCheck} tone="attention" label="Applications to review" value={d.needsAttention.awaitingShortlist} hint={`${d.needsAttention.needsConfirmation} need record confirmation. ${d.needsAttention.source}`} className="h-full" />
        </div>
        <div className="lg:col-span-4">
          <StatCard icon={CalendarClock} tone="verified" label="Interviews to schedule" value={d.interviewsToSchedule.count} hint={`${d.interviewsToSchedule.scheduled} already scheduled. ${d.interviewsToSchedule.source}`} className="h-full" />
        </div>

        {ready.data && (
          <>
            <div className="lg:col-span-7">
              <Heatmap r={ready.data} />
            </div>
            <div className="lg:col-span-5">
              <Training r={ready.data} />
            </div>
          </>
        )}

        <Card className="lg:col-span-7">
          <CardHeader className="flex-row items-center justify-between">
            <CardTitle>Active drives</CardTitle>
            <Button asChild variant="link" size="sm">
              <Link href="/officer/drives">View all</Link>
            </Button>
          </CardHeader>
          <CardContent className="text-sm">
            {d.activeDrives.items.length === 0 ? (
              <EmptyState compact title="No active drives" description="Publish a drive from a pasted job description." action={{ label: "Create a drive", href: "/officer/drives/new" }} />
            ) : (
              <ul className="divide-y rounded-xl border bg-card">
                {d.activeDrives.items.map((x) => (
                  <li key={x.id}>
                    <Link href={`/officer/drives/${x.id}`} className="flex items-center justify-between gap-3 px-3.5 py-3 transition-colors hover:bg-surface">
                      <span className="min-w-0">
                        <b className="block truncate font-medium">{x.company}</b>
                        <span className="block truncate text-xs text-muted-foreground">{x.roleTitle}</span>
                      </span>
                      <span className="metric shrink-0 text-xs text-muted-foreground">apply by {fmtDay(x.deadline)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-5">
          <CardHeader>
            <CardTitle>Jump to</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
              {QUICK.map(({ href, label, icon: Icon }) => (
                <li key={href}>
                  <Link href={href} className="flex items-center gap-2.5 rounded-xl border bg-surface px-3 py-2.5 text-sm font-medium transition-colors hover:border-foreground/25 hover:bg-card">
                    <Icon aria-hidden className="size-4 text-primary" />
                    {label}
                  </Link>
                </li>
              ))}
            </ul>
            {d.skillDemand.skills.length > 0 && (
              <div className="mt-5">
                <p className="text-xs font-medium text-muted-foreground">Most asked skills across drives</p>
                <ul className="mt-2 flex flex-wrap gap-1.5">
                  {d.skillDemand.skills.slice(0, 8).map((s) => (
                    <li key={s.skill} className="rounded-md bg-secondary px-2 py-0.5 text-xs">
                      {s.skill} <span className="metric text-muted-foreground">{s.drives}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
