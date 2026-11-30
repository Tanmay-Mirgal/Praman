"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent } from "@/components/ui/dialog";
import { Input, Textarea } from "@/components/ui/input";
import { EmptyState } from "@/components/shared/EmptyState";
import { Loading } from "@/components/shared/Loader";
import { usePlanIntervention, useRecommendations } from "../hooks/useInterventions";
import type { Suggestion } from "../schemas/types";

const inWeek = () => new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);

/** Skills worth a pre-season session, from the biggest gaps between recruiter demand and what students can prove. */
export function InterventionPlanner() {
  const recs = useRecommendations();
  const [open, setOpen] = useState<Suggestion | null>(null);
  const [date, setDate] = useState(inWeek());
  const [note, setNote] = useState("");
  const plan = usePlanIntervention(() => {
    setOpen(null);
    setNote("");
  });
  const list = recs.data?.recommendations ?? [];
  if (recs.isLoading) return <Loading />;
  if (list.length === 0) return <EmptyState compact title="No sessions recommended" description="Nothing stands out right now: either no drives ask for a skill your students lack, or the groups are too small." />;
  return (
    <>
      <ul className="divide-y overflow-hidden rounded-xl border bg-card">
        {list.map((s) => (
          <li key={s.skill} className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-3 text-sm transition-colors hover:bg-surface">
            <div className="min-w-0">
              <p className="font-medium">{s.skill}</p>
              <p className="text-muted-foreground">{s.reason}</p>
            </div>
            <Button size="sm" variant="outline" onClick={() => setOpen(s)}>Plan a session</Button>
          </li>
        ))}
      </ul>
      <Dialog open={open !== null} onOpenChange={(o) => !o && !plan.isPending && setOpen(null)}>
        <DialogContent title={open ? `Plan a ${open.skill} session` : "Plan a session"} description="The students below cannot prove this skill yet. Their results are tracked from today.">
          {open && (
            <div className="space-y-3 text-sm">
              <p className="max-h-32 overflow-y-auto rounded-lg bg-secondary p-2.5">{open.students.map((s) => s.name).join(", ")}</p>
              <label className="block">
                <span className="mb-1 block font-medium">Date</span>
                <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
              </label>
              <label className="block">
                <span className="mb-1 block font-medium">Note (optional)</span>
                <Textarea value={note} rows={2} maxLength={500} onChange={(e) => setNote(e.target.value)} />
              </label>
              <div className="flex justify-end gap-2">
                <DialogClose render={<Button variant="ghost" disabled={plan.isPending} />}>Cancel</DialogClose>
                <Button disabled={!date || plan.isPending} onClick={() => plan.mutate({ skill: open.skill, studentIds: open.students.map((s) => s.id), plannedFor: new Date(date).toISOString(), note: note.trim() || undefined })}>
                  {plan.isPending ? "Saving..." : "Plan session"}
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
