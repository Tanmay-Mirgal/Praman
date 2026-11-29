"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/input";
import { EmptyState } from "@/components/shared/EmptyState";
import { Loading } from "@/components/shared/Loader";
import { useDecideAppeal, useDriveAppeals } from "../hooks/useAppeals";

/** Officer: appeals on this drive. Accepting lets that student apply; the student is emailed the outcome when mail is set up. */
export function AppealsPanel({ driveId }: { driveId: string }) {
  const q = useDriveAppeals(driveId);
  const [open, setOpen] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const decide = useDecideAppeal(driveId, () => {
    setOpen(null);
    setNote("");
  });
  const rows = q.data?.appeals ?? [];
  return (
    <Card>
      <CardHeader>
        <CardTitle>Appeals</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {q.isLoading ? (
          <Loading />
        ) : rows.length === 0 ? (
          <EmptyState compact title="No appeals for this drive" description="Students who miss a CGPA, backlog or branch rule can ask for an exception here." />
        ) : (
          rows.map((a) => (
            <div key={a.id} className="space-y-2 rounded-lg border p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-semibold">{a.student.name}{a.student.branch ? ` · ${a.student.branch}` : ""}</p>
                  <p className="text-muted-foreground">Confirmed CGPA {a.student.cgpa ?? "not confirmed"}{a.student.backlogs !== null ? `, backlogs ${a.student.backlogs}` : ""}</p>
                </div>
                <span className="metric text-xs text-muted-foreground">{a.status}</span>
              </div>
              <p className="text-muted-foreground">{a.ruleMessage}</p>
              <p className="rounded-lg bg-secondary p-2.5">{a.reason}</p>
              {a.decisionNote && <p className="text-muted-foreground">Your note: {a.decisionNote}</p>}
              {a.status === "pending" &&
                (open === a.id ? (
                  <div className="space-y-2">
                    <label className="block">
                      <span className="mb-1 block text-muted-foreground">Note for the student (required to decline)</span>
                      <Textarea value={note} rows={2} maxLength={500} onChange={(e) => setNote(e.target.value)} />
                    </label>
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" disabled={decide.isPending} onClick={() => decide.mutate({ id: a.id, decision: "accept", note: note.trim() || undefined })}>Accept appeal</Button>
                      <Button size="sm" variant="outline" disabled={decide.isPending || !note.trim()} onClick={() => decide.mutate({ id: a.id, decision: "reject", note: note.trim() })}>Decline</Button>
                      <Button size="sm" variant="ghost" onClick={() => setOpen(null)}>Cancel</Button>
                    </div>
                  </div>
                ) : (
                  <Button size="sm" variant="outline" onClick={() => { setOpen(a.id); setNote(""); }}>Review</Button>
                ))}
            </div>
          ))
        )}
      </CardContent>
    </Card>
  );
}
