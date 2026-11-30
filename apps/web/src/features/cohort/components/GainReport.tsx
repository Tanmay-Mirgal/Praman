"use client";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/shared/EmptyState";
import { Loading } from "@/components/shared/Loader";
import { useCompleteIntervention, useInterventions } from "../hooks/useInterventions";

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });

/** Planned and finished sessions, with how many participants became verified since and the change in shortlist rate. Never claims cause. */
export function GainReport() {
  const q = useInterventions();
  const done = useCompleteIntervention();
  if (q.isLoading) return <Loading />;
  const rows = q.data?.interventions ?? [];
  if (rows.length === 0) return <EmptyState compact title="No sessions planned yet" description="Plan one from the recommendations above and its results show up here." />;
  return (
    <ul className="space-y-3">
      {rows.map((r) => (
        <li key={r.id} className="space-y-3 rounded-xl border bg-card p-4 text-sm">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="font-semibold">{r.skill} <span className="font-normal text-muted-foreground">· {r.participants} students · {day(r.plannedFor)}</span></p>
              {r.note && <p className="text-muted-foreground">{r.note}</p>}
            </div>
            {r.status === "planned" ? (
              <Button size="sm" variant="outline" disabled={done.isPending} onClick={() => done.mutate(r.id)}>Mark completed</Button>
            ) : (
              <span className="metric text-xs text-muted-foreground">Completed {r.completedAt ? day(r.completedAt) : ""}</span>
            )}
          </div>
          <dl className="grid gap-2 sm:grid-cols-3 [&>div]:rounded-lg [&>div]:bg-surface [&>div]:p-2.5">
            <div><dt className="text-xs text-muted-foreground">Verified since</dt><dd className="metric text-base font-medium">+{r.gain.verifiedLift} <span className="text-xs text-muted-foreground">({r.gain.verifiedNow}/{r.gain.participants} now)</span></dd></div>
            <div>
              <dt className="text-xs text-muted-foreground">Shortlist rate change</dt>
              <dd className="metric">{r.gain.shortlistRateDelta === null ? "Not enough applications" : `${r.gain.shortlistRateDelta > 0 ? "+" : ""}${r.gain.shortlistRateDelta} pts`}</dd>
            </div>
            <div><dt className="text-xs text-muted-foreground">Applications (before / after)</dt><dd className="metric">{r.gain.applicationsBefore} / {r.gain.applicationsAfter}</dd></div>
          </dl>
          <p className="text-xs text-muted-foreground">{r.gain.note}</p>
        </li>
      ))}
    </ul>
  );
}
