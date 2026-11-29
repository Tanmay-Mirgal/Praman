"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { useMySignoffs, useRequestSignoff, useWithdrawSignoff } from "../hooks/useSignoffs";
import { SIGNOFF_NOTE_MAX } from "../schemas/types";

const norm = (s: string) => s.trim().toLowerCase();

/** Inside the proof drawer: ask a placement officer to review and sign off one skill, and see where the last request stands. */
export function RequestSignoffButton({ skill }: { skill: string }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const mine = useMySignoffs();
  const send = useRequestSignoff(() => {
    setOpen(false);
    setNote("");
  });
  const withdraw = useWithdrawSignoff();
  const last = (mine.data?.signoffs ?? []).find((s) => norm(s.skill) === norm(skill));

  if (last?.status === "pending")
    return (
      <div className="space-y-2 rounded-lg bg-secondary p-3 text-sm" role="status">
        <p className="font-medium">Waiting for a placement officer</p>
        <p className="text-muted-foreground">You asked for a sign-off on {skill}. You will see their answer here.</p>
        <Button size="sm" variant="outline" disabled={withdraw.isPending} onClick={() => withdraw.mutate(last.id)}>Withdraw request</Button>
      </div>
    );

  return (
    <div className="space-y-2 rounded-lg bg-secondary p-3 text-sm">
      {last?.status === "declined" && (
        <p role="status" className="text-muted-foreground">
          Your last request was declined{last.decidedByName ? ` by ${last.decidedByName}` : ""}.{last.decisionNote ? ` They said: "${last.decisionNote}"` : ""}
        </p>
      )}
      <p className="font-medium">Ask a placement officer to sign off {skill}</p>
      {!open ? (
        <Button size="sm" variant="outline" onClick={() => setOpen(true)}>Request sign-off</Button>
      ) : (
        <>
          <label className="block">
            <span className="mb-1 block text-muted-foreground">What can the officer look at? (optional)</span>
            <Textarea value={note} maxLength={SIGNOFF_NOTE_MAX} rows={3} onChange={(e) => setNote(e.target.value)} placeholder="A project, repository or certificate that shows this skill" />
          </label>
          <div className="flex gap-2">
            <Button size="sm" disabled={send.isPending} onClick={() => send.mutate({ skill, note: note.trim() || undefined })}>Send request</Button>
            <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
          </div>
        </>
      )}
    </div>
  );
}
