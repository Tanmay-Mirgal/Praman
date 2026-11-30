"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent } from "@/components/ui/card";
import { Textarea } from "@/components/ui/input";
import { EmptyState } from "@/components/shared/EmptyState";
import { Loading } from "@/components/shared/Loader";
import { PageHeader } from "@/components/shared/PageHeader";
import { useDecideSignoff, useSignoffQueue } from "../hooks/useSignoffs";
import { SIGNOFF_NOTE_MAX, type Signoff, type SignoffStatus } from "../schemas/types";

const TABS: Array<[SignoffStatus, string]> = [["pending", "Waiting"], ["approved", "Approved"], ["declined", "Declined"]];
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) : "");

/** Officer queue: skills students ask to have signed off. Approving makes the skill Verified; the decision is recorded in the audit log. */
export function SignoffQueue() {
  const [tab, setTab] = useState<SignoffStatus>("pending");
  const q = useSignoffQueue(tab);
  const [open, setOpen] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const decide = useDecideSignoff(() => {
    setOpen(null);
    setNote("");
  });
  const rows = q.data?.signoffs ?? [];

  return (
    <div className="space-y-6">
      <PageHeader title="Sign-off requests" hint="Students ask you to review the evidence behind a skill. Approving marks it Verified." />
      <Tabs value={tab} onValueChange={(v) => setTab(v as SignoffStatus)}>
        <TabsList aria-label="Request status">
          {TABS.map(([s, label]) => (
            <TabsTrigger key={s} value={s}>
              {label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      {q.isLoading ? (
        <Loading />
      ) : rows.length === 0 ? (
        <EmptyState compact title={tab === "pending" ? "No sign-off requests waiting" : `No ${tab} requests`} description={tab === "pending" ? "When a student asks you to sign off a skill it shows up here." : undefined} />
      ) : (
        <ul className="space-y-3">
          {rows.map((r: Signoff) => (
            <li key={r.id}>
              <Card>
                <CardContent className="space-y-3 py-4 text-sm">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold">{r.skill}</p>
                      <p className="text-muted-foreground">{r.student?.name}{r.student?.branch ? ` · ${r.student.branch}` : ""} · asked {when(r.createdAt)}</p>
                    </div>
                    {r.status !== "pending" && <span className="metric text-xs text-muted-foreground">{r.status} {when(r.decidedAt)}{r.decidedByName ? ` by ${r.decidedByName}` : ""}</span>}
                  </div>
                  {r.note && <p className="rounded-lg bg-secondary p-2.5">{r.note}</p>}
                  {r.decisionNote && <p className="text-muted-foreground">Your note: {r.decisionNote}</p>}
                  {r.status === "pending" &&
                    (open === r.id ? (
                      <div className="space-y-2">
                        <label className="block">
                          <span className="mb-1 block text-muted-foreground">Note for the student (optional)</span>
                          <Textarea value={note} maxLength={SIGNOFF_NOTE_MAX} rows={2} onChange={(e) => setNote(e.target.value)} />
                        </label>
                        <div className="flex flex-wrap gap-2">
                          <Button size="sm" disabled={decide.isPending} onClick={() => decide.mutate({ id: r.id, decision: "approve", note: note.trim() || undefined })}>Approve and verify</Button>
                          <Button size="sm" variant="outline" disabled={decide.isPending} onClick={() => decide.mutate({ id: r.id, decision: "decline", note: note.trim() || undefined })}>Decline</Button>
                          <Button size="sm" variant="ghost" onClick={() => setOpen(null)}>Cancel</Button>
                        </div>
                      </div>
                    ) : (
                      <Button size="sm" variant="outline" onClick={() => { setOpen(r.id); setNote(""); }}>Review</Button>
                    ))}
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
