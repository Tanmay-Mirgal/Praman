"use client";
import { Fragment, useState } from "react";
import Link from "next/link";
import { Gauge, History as HistoryIcon, Target, Trophy } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { errorText, pct } from "@/features/mock-interview/format";
import type { Dashboard, SessionView } from "@/features/mock-interview/schemas/types";
import { fmtDate } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/shared/EmptyState";
import { PageHeader } from "@/components/shared/PageHeader";
import { StatCard } from "@/components/shared/StatCard";
import { Table, Td, Th } from "@/components/ui/table";
import { useToast } from "@/components/providers";
import { Skeleton } from "@/features/mock-interview/components/bits";
import { nextHref } from "@/features/mock-interview/components/Steps";
import { RecordingPlayer } from "./RecordingPlayer";
import { ScoreTrend } from "./ScoreTrend";

const STATE_LABEL: Record<string, [string, "unverified" | "progress" | "verified" | "attention" | "blocked"]> = {
  COMPLETED: ["Completed", "verified"], ABANDONED: ["Abandoned", "unverified"], EXPIRED: ["Expired", "unverified"], FAILED: ["Needs retry", "blocked"], INTERRUPTED: ["Interrupted", "attention"],
};

/** Past interviews: how many, how the scores are moving, and a way back into every report and recording. */
export function HistoryScreen() {
  const qc = useQueryClient();
  const toast = useToast();
  const [replay, setReplay] = useState<string | null>(null);
  const sessions = useQuery({ queryKey: ["aimock", "sessions"], queryFn: () => api<{ sessions: SessionView[] }>("/aimock/sessions") });
  const dash = useQuery({ queryKey: ["aimock", "dashboard"], queryFn: () => api<Dashboard>("/aimock/dashboard") });
  const del = useMutation({
    mutationFn: (id: string) => api(`/aimock/sessions/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      toast("Attempt and its data deleted", "success");
      qc.invalidateQueries({ queryKey: ["aimock"] });
    },
    onError: (e) => toast(errorText(e)),
  });
  const rows = sessions.data?.sessions ?? [];
  const overallOf = new Map((dash.data?.recent ?? []).map((r) => [r.id, r.overall]));
  const loading = sessions.isLoading || dash.isLoading;
  const stats = dash.data?.stats;

  return (
    <div className="space-y-5">
      <PageHeader title="Interview history" hint="Every mock interview you have started. Deleting an attempt removes its questions, code, transcript, recording and report.">
        <Button asChild variant="outline"><Link href="/student/practice">Back to dashboard</Link></Button>
      </PageHeader>

      {loading ? (
        <div className="space-y-4" aria-busy><Skeleton className="h-24" /><Skeleton className="h-48" /><Skeleton className="h-32" /></div>
      ) : !rows.length ? (
        <EmptyState icon={HistoryIcon} title="No interviews yet" description="Your finished interviews, score trends, reports and recordings will collect here." action={{ label: "Start your first mock interview", href: "/student/practice" }} />
      ) : (
        <>
          <section className="grid gap-3 sm:grid-cols-3" aria-label="Summary">
            <StatCard icon={Trophy} tone="verified" label="Interviews finished" value={stats?.completed ?? 0} hint={`${rows.length} started in total`} />
            <StatCard icon={Gauge} tone="progress" label="Average overall score" value={pct(stats?.averageOverall)} hint="Across your finished interviews" />
            <StatCard icon={Target} tone="attention" label="Latest readiness" value={pct(stats?.readiness)} hint="Overall, pulled toward your weakest round" />
          </section>

          <Card>
            <CardContent className="space-y-3">
              <h2 className="font-sans text-sm font-semibold">Score trend</h2>
              <ScoreTrend points={dash.data?.trend.filter((t) => t.overall !== null) as Array<{ id: string; at: string; overall: number | null; aptitude: number | null; coding: number | null; interview: number | null }> ?? []} />
            </CardContent>
          </Card>

          <Card>
            <CardContent>
              <Table>
                <thead><tr><Th>Started</Th><Th>Role</Th><Th>Difficulty</Th><Th>Overall</Th><Th>Status</Th><Th><span className="sr-only">Actions</span></Th></tr></thead>
                <tbody>
                  {rows.map((s) => {
                    const [label, tone] = STATE_LABEL[s.state] ?? ["In progress", "progress"];
                    const overall = overallOf.get(s.id);
                    return (
                      <Fragment key={s.id}>
                        <tr>
                          <Td>{fmtDate(s.createdAt)}</Td>
                          <Td>{s.config.role}</Td>
                          <Td className="capitalize">{s.config.difficulty}</Td>
                          <Td className="metric">{overall === undefined ? "-" : pct(overall)}</Td>
                          <Td><Badge variant={tone}>{label}</Badge></Td>
                          <Td className="whitespace-nowrap text-right">
                            {s.state === "COMPLETED" ? <Link className="text-primary underline underline-offset-2" href={`/student/practice/${s.id}/report`}>Open report</Link> : s.active ? <Link className="text-primary underline underline-offset-2" href={nextHref(s)}>Continue</Link> : null}
                            {s.hasRecording && <Button variant="link" size="sm" className="ml-3" aria-expanded={replay === s.id} onClick={() => setReplay(replay === s.id ? null : s.id)}>{replay === s.id ? "Hide recording" : "Replay"}</Button>}
                            {!s.active || s.state === "FAILED" ? (
                              <Button variant="link" size="sm" className="ml-3 text-blocked-fg" disabled={del.isPending} onClick={() => confirm("Delete this attempt and everything stored for it, including any recording? This cannot be undone.") && del.mutate(s.id)}>Delete</Button>
                            ) : null}
                          </Td>
                        </tr>
                        {replay === s.id && <tr><Td colSpan={6}><RecordingPlayer sessionId={s.id} available /></Td></tr>}
                      </Fragment>
                    );
                  })}
                </tbody>
              </Table>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
