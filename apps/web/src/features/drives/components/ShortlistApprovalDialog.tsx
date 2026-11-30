"use client";
import { useEffect, useMemo, useState } from "react";
import { useToast } from "@/components/providers";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, SheetContent } from "@/components/ui/dialog";
import { Input, Textarea } from "@/components/ui/input";
import { Loading } from "@/components/shared/Loader";
import { Table, Td, Th } from "@/components/ui/table";
import { useConfirmShortlist, useShortlistPreview } from "../hooks/useShortlist";
import { downloadShortlistCsv } from "../services/driveApi";
import { BLOCKING_ISSUES, ISSUE_LABEL } from "../schemas/types";

/**
 * The mandatory review before anything is sent. Opening it changes nothing. The officer checks who is included, reads
 * the email, sees the exact recipient count, and only then confirms. Confirm is disabled while it is in flight.
 */
export function ShortlistApprovalDialog({ driveId, ids, onClose }: { driveId: string; ids: string[] | null; onClose: () => void }) {
  const { preview, error } = useShortlistPreview(driveId, ids);
  const toast = useToast();
  const [include, setInclude] = useState<Set<string>>(new Set());
  const [subject, setSubject] = useState("");
  const [note, setNote] = useState("");
  const confirm = useConfirmShortlist(driveId, onClose);

  useEffect(() => {
    if (!preview) return;
    setInclude(new Set(preview.recipients.map((r) => r.applicationId)));
    setSubject(preview.email.subject);
    setNote("");
  }, [preview]);

  const chosen = useMemo(() => (preview?.recipients ?? []).filter((r) => include.has(r.applicationId)), [preview, include]);
  const willEmail = chosen.filter((r) => !r.issues.some((i) => BLOCKING_ISSUES.includes(i))).length;
  const send = (notify: boolean) => confirm.mutate({ applicationIds: chosen.map((r) => r.applicationId), subject, note, notify });

  return (
    <Dialog open={ids !== null} onOpenChange={(o) => !o && !confirm.isPending && onClose()}>
      <SheetContent title="Review the shortlist" className="max-w-3xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-xl font-semibold">Review before sending</h3>
            <p className="text-sm text-muted-foreground">Nothing is shortlisted or emailed until you confirm.</p>
          </div>
          <DialogClose render={<Button variant="ghost" size="sm" disabled={confirm.isPending} />}>Close</DialogClose>
        </div>
        {error && <p role="alert" className="mt-4 text-destructive">{error}</p>}
        {!preview && !error && <Loading />}
        {preview && (
          <div className="mt-4 space-y-4 text-sm">
            {!preview.emailConfigured && (
              <p role="alert" className="rounded-lg border border-attention/30 bg-attention-soft p-3 text-attention-fg">Email is not set up on this server (SMTP). You can still approve without emailing, then tell students yourself.</p>
            )}
            <Table>
              <thead>
                <tr><Th><span className="sr-only">Include</span></Th><Th>Student</Th><Th>Branch</Th><Th>CGPA</Th><Th>Match</Th><Th>Verified</Th><Th>Email</Th></tr>
              </thead>
              <tbody>
                {preview.recipients.map((r) => (
                  <tr key={r.applicationId}>
                    <Td><input type="checkbox" aria-label={`Include ${r.name}`} checked={include.has(r.applicationId)} onChange={(e) => setInclude((s) => { const n = new Set(s); if (e.target.checked) n.add(r.applicationId); else n.delete(r.applicationId); return n; })} /></Td>
                    <Td>
                      {r.name}
                      {r.issues.length > 0 && <span className="mt-0.5 flex flex-wrap gap-1">{r.issues.map((i) => <span key={i} className={`rounded px-1.5 text-xs ${BLOCKING_ISSUES.includes(i) ? "bg-destructive/10 text-destructive" : "bg-secondary text-muted-foreground"}`}>{ISSUE_LABEL[i]}</span>)}</span>}
                    </Td>
                    <Td>{[r.branch, r.gradYear].filter(Boolean).join(" · ") || "-"}</Td>
                    <Td className="metric">{r.cgpa ?? "-"}</Td>
                    <Td className="metric">{Math.round(r.matchScore)}%</Td>
                    <Td className="metric">{r.verifiedCount}</Td>
                    <Td className="break-all">{r.email ?? "-"}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
            <section className="space-y-2" aria-label="Email">
              <label className="block">
                <span className="mb-1 block font-medium">Subject</span>
                <Input value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={200} />
              </label>
              <label className="block">
                <span className="mb-1 block font-medium">Optional note added to every email</span>
                <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} />
              </label>
              <pre className="whitespace-pre-wrap rounded-lg border bg-secondary p-3 font-sans text-xs" aria-label="Email preview">{`From: ${preview.email.from ?? "(not set)"}\nSubject: ${subject}\n\n${preview.email.text.replace(/Hi [^,]+,/, "Hi <student name>,").replace(/\n\n\nYour placement/, `\n\n${note ? note + "\n\n" : ""}Your placement`)}`}</pre>
            </section>
            <p className="font-medium" role="status">
              {preview.emailConfigured ? `${willEmail} of ${chosen.length} selected student${chosen.length === 1 ? "" : "s"} will be emailed.` : `${chosen.length} selected. Email is not set up, so nothing would be sent.`}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button disabled={confirm.isPending || chosen.length === 0 || !preview.emailConfigured || willEmail === 0} onClick={() => send(true)}>
                {confirm.isPending ? "Queuing..." : "Confirm Approval & Queue Emails"}
              </Button>
              <Button variant="outline" disabled={confirm.isPending || chosen.length === 0} onClick={() => send(false)}>Approve without emailing</Button>
              <Button variant="ghost" disabled={chosen.length === 0} onClick={() => void downloadShortlistCsv(driveId, chosen.map((r) => r.applicationId)).catch((e) => toast(e instanceof Error ? e.message : "Export failed"))}>Export CSV</Button>
            </div>
          </div>
        )}
      </SheetContent>
    </Dialog>
  );
}
