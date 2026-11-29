"use client";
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
        <CardTitle>Email delivery</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {!isLoading && batches.length === 0 && <EmptyState compact title="No emails queued yet. They appear here after you confirm a shortlist." />}
        {batches.map((b) => {
          const p = b.progress;
          const pct = p.total ? Math.round(((p.sent + p.failed) / p.total) * 100) : 0;
          return (
            <div key={b.id} className="space-y-2 rounded-lg border p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-medium">{b.subject}</p>
                  <p className="text-xs text-muted-foreground">{fmtDate(b.createdAt)}</p>
                </div>
                <p className="metric" role="status" aria-live="polite">Sent {p.sent} · Queued {p.queued + p.processing} · Failed {p.failed}</p>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-secondary" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Delivery progress">
                <div className="h-full bg-verified transition-[width]" style={{ width: `${pct}%` }} />
              </div>
              {b.failed.length > 0 && (
                <>
                  <ul className="space-y-1 text-muted-foreground">
                    {b.failed.map((f) => (
                      <li key={f.jobId}><b className="text-foreground">{f.name}</b> ({f.to || "no address"}): {f.reason}</li>
                    ))}
                  </ul>
                  <Button size="sm" variant="outline" disabled={retrying} onClick={() => retry(b.id)}>Retry failed</Button>
                </>
              )}
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}
