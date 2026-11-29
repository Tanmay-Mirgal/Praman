"use client";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
    <Card>
      <CardHeader>
        <CardTitle>Batch readiness</CardTitle>
        <p className="text-sm text-claim">For each skill employers ask for, how many of your {r.students} students can prove it.</p>
        <p className="mt-2 flex flex-wrap gap-3 text-xs text-claim">
          <span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-seal" />Verified</span>
          <span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-evid" />In Progress</span>
          <span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-lapse" />Unverified</span>
          <span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-line" />Missing</span>
        </p>
      </CardHeader>
      <CardContent>
        {r.skills.length === 0 ? (
          <EmptyState compact title="Publish a drive to see which skills your batch is missing." />
        ) : (
          <ul className="space-y-3 text-sm">
            {r.skills.map((s) => (
              <li key={s.skill}>
                <div className="flex justify-between gap-2">
                  <b>{s.skill}</b>
                  <span className="text-xs text-claim">
                    {s.verified + s.evidence} of {r.students} proven · asked by {s.drives} of {r.drives} drives
                  </span>
                </div>
                <div className="mt-1 flex h-2.5 overflow-hidden rounded-full bg-line">
                  {seg(s.verified, "bg-seal", "verified")}
                  {seg(s.evidence, "bg-evid", "with evidence")}
                  {seg(s.self, "bg-lapse", "self-declared")}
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
    <Card>
      <CardHeader>
        <CardTitle>Workshops to run</CardTitle>
        <p className="text-sm text-claim">Students who cannot yet prove the same in-demand skill, grouped so one workshop covers them.</p>
      </CardHeader>
      <CardContent>
        {r.training.length === 0 ? (
          <EmptyState compact title="No shared gaps right now." />
        ) : (
          <ul className="space-y-3 text-sm">
            {r.training.map((g) => (
              <li key={g.skill} className="rounded-lg border border-line p-3">
                <div className="flex justify-between gap-2">
                  <b>{g.skill} workshop</b>
                  <Badge variant="attention">{g.students.length} students</Badge>
                </div>
                <p className="mt-1 flex flex-wrap gap-x-2 gap-y-0.5 text-xs text-claim">
                  {g.students.slice(0, 6).map((st) => (
                    <Link key={st.id} className="underline" href={`/officer/students/${st.id}`}>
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

export default function OfficerHome() {
  const q = useQuery({ queryKey: ["officer-dash"], queryFn: () => api<Dash>("/officer/dashboard") });
  const ready = useQuery({ queryKey: ["officer-readiness"], queryFn: () => api<Readiness>("/officer/readiness") });
  if (!q.data) return <Loading />;
  const d = q.data;
  const first = d.needsAttention.perDrive[0];
  return (
    <>
      <PageHeader title="Placement overview" hint="Every number below comes from your college's records. The line under each one says where it comes from." />
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-ink p-4 text-white">
        <div>
          <p className="text-xs uppercase tracking-wide text-white/60">Your next action</p>
          <p className="mt-0.5 font-medium">
            {first ? `${first.applications} application(s) to ${first.company} are waiting for a shortlist.` : "No applications are waiting. Publish a drive to get started."}
          </p>
        </div>
        <Button asChild>
          <Link href={first ? `/officer/drives/${first.driveId}` : "/officer/drives/new"}>{first ? "Generate shortlist" : "Create a drive"}</Link>
        </Button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Active drives" value={d.activeDrives.count} hint={d.activeDrives.source} />
        <StatCard label="Applications to review" value={d.needsAttention.awaitingShortlist} hint={`${d.needsAttention.needsConfirmation} need record confirmation. ${d.needsAttention.source}`} />
        <StatCard label="Interviews to schedule" value={d.interviewsToSchedule.count} hint={`${d.interviewsToSchedule.scheduled} already scheduled. ${d.interviewsToSchedule.source}`} />
        <StatCard label="Cohort roadmap progress" value={d.cohortProgress.averagePercent === null ? "-" : `${d.cohortProgress.averagePercent}%`} hint={d.cohortProgress.source} />
      </div>

      {ready.data && (
        <div className="grid items-start gap-5 lg:grid-cols-5">
          <div className="lg:col-span-3">
            <Heatmap r={ready.data} />
          </div>
          <div className="lg:col-span-2">
            <Training r={ready.data} />
          </div>
        </div>
      )}

      <div className="grid gap-5">
        <Card>
          <CardHeader>
            <CardTitle>Active drives</CardTitle>
          </CardHeader>
          <CardContent className="text-sm">
            {d.activeDrives.items.length === 0 ? (
              <EmptyState compact title="No active drives" description="Publish a drive from a pasted job description." action={{ label: "Create a drive", href: "/officer/drives/new" }} />
            ) : (
              <ul className="space-y-1.5">
                {d.activeDrives.items.map((x) => (
                  <li key={x.id} className="flex justify-between gap-2">
                    <Link className="underline" href={`/officer/drives/${x.id}`}>
                      {x.company} · {x.roleTitle}
                    </Link>
                    <span className="text-claim">apply by {fmtDay(x.deadline)}</span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

    </>
  );
}
