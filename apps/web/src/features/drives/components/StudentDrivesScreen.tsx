"use client";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type SkillMatch, type StudentDrive } from "@/lib/api";
import { useToast } from "@/components/providers";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/shared/EmptyState";
import { Loading } from "@/components/shared/Loader";
import { PageHeader } from "@/components/shared/PageHeader";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { fmtDate, fmtDay } from "@/components/wizard";

const VERDICT = {
  eligible: { text: "You qualify", tone: "verified" },
  needs_confirmation: { text: "Needs confirmation", tone: "attention" },
  not_eligible: { text: "Not eligible", tone: "blocked" },
} as const;
const STAGE: Record<string, string> = {
  applied: "Applied. Waiting for the officer's shortlist",
  shortlisted: "Shortlisted. Interview time coming soon",
  interview_scheduled: "Interview scheduled",
  rejected: "Not selected",
  withdrawn: "Withdrawn",
};

function Matches({ title, items }: { title: string; items: SkillMatch[] }) {
  if (!items.length) return null;
  return (
    <div>
      <p className="text-xs font-medium text-claim">{title}</p>
      <ul className="mt-1 flex flex-wrap gap-1.5">
        {items.map((m) => (
          <li key={m.skill} className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs ${m.matched ? "border-seal/40 bg-seal-soft" : "border-line bg-white text-claim"}`}>
            <span aria-hidden>{m.matched ? "✓" : "✗"}</span>
            <span className="sr-only">{m.matched ? "Matched:" : "Missing:"}</span>
            {m.skill}
            {m.status && <StatusBadge status={m.status} />}
          </li>
        ))}
      </ul>
    </div>
  );
}

interface GapReport {
  officerNote: string | null;
  gaps: Array<{ skill: string; kind: "required" | "preferred"; state: "missing" | "self_declared"; fix: string }>;
  records: string[];
}

function GapReportBox({ applicationId }: { applicationId: string }) {
  const q = useQuery({ queryKey: ["gap-report", applicationId], queryFn: () => api<GapReport>(`/me/applications/${applicationId}/gap-report`) });
  if (!q.data) return <Loading />;
  const r = q.data;
  return (
    <div className="space-y-2 rounded-lg border border-lapse/30 bg-lapse-soft p-3">
      <p className="font-medium">Gap report: what to fix before the next drive</p>
      {r.officerNote && <p>Officer note: {r.officerNote}</p>}
      {r.gaps.length === 0 && r.records.length === 0 && <p className="text-claim">No skill gaps found against this drive. Ask your officer for feedback.</p>}
      <ul className="space-y-1">
        {r.gaps.map((g) => (
          <li key={g.skill}>
            <b>{g.skill}</b> <span className="text-claim">({g.kind}, {g.state === "missing" ? "missing" : "unproven"}).</span> {g.fix}
          </li>
        ))}
        {r.records.map((m) => (
          <li key={m}>{m}</li>
        ))}
      </ul>
      <div className="flex gap-2">
        <Button asChild variant="outline">
          <Link href="/student/roadmap">Open my roadmap</Link>
        </Button>
        <Button asChild variant="outline">
          <Link href="/student/skills">Take skill tests</Link>
        </Button>
      </div>
    </div>
  );
}

function DriveItem({ d }: { d: StudentDrive }) {
  const qc = useQueryClient();
  const toast = useToast();
  const e = d.eligibility;
  const apply = useMutation({
    mutationFn: () => api("/me/applications", { body: { driveId: d.id } }),
    onSuccess: () => {
      toast(`Applied to ${d.company}`, "success");
      qc.invalidateQueries({ queryKey: ["my-drives"] });
    },
  });
  const v = VERDICT[e.verdict];
  const blocked = e.verdict === "not_eligible" || !d.open;
  return (
    <Card>
      <CardHeader className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <CardTitle>
            {d.company} <span className="font-normal text-claim">· {d.roleTitle}</span>
          </CardTitle>
          <p className="text-sm text-claim">
            Apply by <b className="text-ink">{fmtDay(d.deadline)}</b>
            {!d.open && " (closed)"}
          </p>
        </div>
        <Badge variant={v.tone}>{v.text}</Badge>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p>{e.summary}</p>
        <Matches title="Required skills" items={e.required} />
        <Matches title="Preferred skills (these never block you)" items={e.preferred} />
        <ul className="space-y-1">
          {e.reasons.map((r) => (
            <li key={r.ruleId} className="flex gap-2">
              <span aria-hidden>{r.status === "met" ? "✓" : r.status === "not_met" ? "✗" : "?"}</span>
              <span>
                <b>{r.label}.</b> <span className="text-claim">{r.message}</span>
              </span>
            </li>
          ))}
          {e.reasons.length === 0 && <li className="text-claim">This drive has no published requirements.</li>}
        </ul>

        {d.interviews.map((i) => (
          <p key={i.id} className="rounded-lg bg-evid-soft p-2 text-evid">
            Interview: <b>{fmtDate(i.start)}</b> to {new Date(i.end).toLocaleTimeString(undefined, { timeStyle: "short" })}
            {i.interviewer && ` with ${i.interviewer}`}
          </p>
        ))}

        {d.application && d.application.stage === "rejected" && <GapReportBox applicationId={d.application.id} />}

        <div className="flex flex-wrap items-center gap-3">
          {d.application ? (
            <Badge variant="progress">{STAGE[d.application.stage] ?? d.application.stage}</Badge>
          ) : (
            <Button disabled={blocked || apply.isPending} onClick={() => apply.mutate()}>
              {apply.isPending ? "Applying..." : e.verdict === "needs_confirmation" ? "Apply (officer will confirm records)" : "Apply"}
            </Button>
          )}
          {!d.application && e.verdict === "not_eligible" && <span className="text-xs text-claim">Update your profile if you do have the missing skills.</span>}
        </div>
      </CardContent>
    </Card>
  );
}

export function StudentDrivesScreen() {
  const q = useQuery({ queryKey: ["my-drives"], queryFn: () => api<{ drives: StudentDrive[] }>("/me/drives") });
  const upcoming = (q.data?.drives ?? []).filter((d) => d.open || d.application);
  return (
    <>
      <PageHeader title="Placement drives" hint="Upcoming drives at your college, which requirements you meet and why. Practice results never decide eligibility." />
      {q.isLoading && <Loading />}
      {q.data && upcoming.length === 0 && <EmptyState compact title="No upcoming drives right now. Your Placement Officer publishes them here." />}
      {upcoming.map((d) => (
        <DriveItem key={d.id} d={d} />
      ))}
    </>
  );
}
