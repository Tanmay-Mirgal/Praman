"use client";
import { Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/shared/EmptyState";
import { fmtDate } from "@/components/wizard";
import { useEmailBatches } from "../hooks/useShortlist";

/** Live delivery status of the shortlist emails: Sent, Queued, Failed, with the exact reason and a Retry Failed button. */
export function DeliveryPanel({ driveId }: { driveId: string }) {
  const { batches, isLoading, retry, retrying } = useEmailBatches(driveId);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Mail aria-hidden className="size-4 text-muted-foreground" /> Email delivery
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {!isLoading && batches.length === 0 && <EmptyState compact title="No emails queued yet. They appear here after you confirm a shortlist." />}
        {batches.map((b) => {
          const p = b.progress;
          const pct = p.total ? Math.round(((p.sent + p.failed) / p.total) * 100) : 0;
          return (
            <div key={b.id} className="space-y-3 rounded-xl border bg-surface p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-medium">{b.subject}</p>
                  <p className="metric text-xs text-muted-foreground">{fmtDate(b.createdAt)}</p>
                </div>
                <p className="flex flex-wrap gap-1.5 text-xs" role="status" aria-live="polite">
                  <span className="metric rounded-full bg-verified-soft px-2.5 py-0.5 text-verified-fg">Sent {p.sent}</span>
                  <span className="metric rounded-full bg-progress-soft px-2.5 py-0.5 text-progress-fg">Queued {p.queued + p.processing}</span>
                  <span className={`metric rounded-full px-2.5 py-0.5 ${p.failed ? "bg-blocked-soft text-blocked-fg" : "bg-secondary text-muted-foreground"}`}>Failed {p.failed}</span>
                </p>
              </div>
              <div className="flex items-center gap-3">
                <div className="h-2 flex-1 overflow-hidden rounded-full bg-secondary" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Delivery progress">
                  <div className="h-full rounded-full bg-verified transition-[width]" style={{ width: `${pct}%` }} />
                </div>
                <span className="metric w-10 text-right text-xs text-muted-foreground">{pct}%</span>
              </div>
              {b.failed.length > 0 && (
                <>
                  <ul className="space-y-1 text-muted-foreground">
                    {b.failed.map((f) => (
                      <li key={f.jobId}>
                        <b className="text-foreground">{f.name}</b> ({f.to || "no address"}): {f.reason}
                      </li>
                    ))}
                  </ul>
                  <Button size="sm" variant="outline" disabled={retrying} onClick={() => retry(b.id)}>
                    Retry failed
                  </Button>
                </>
              )}
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}
