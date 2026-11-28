"use client";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type Reason } from "@/lib/api";
import { fmtDate } from "@/lib/utils";
import { useToast } from "@/components/providers";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Dialog,
  DialogClose,
  DialogContent,
  DialogTrigger,
  Empty,
  Loading,
  Textarea,
} from "@/components/ui/primitives";

interface Application {
  id: string;
  driveId: string;
  stage: string;
  offer?: { ctc?: number; status?: string };
}

const STAGE_FLOW = ["applied", "shortlisted", "interviewed", "offered", "joined"];

function StageTracker({ app }: { app: Application }) {
  const exited = ["rejected", "withdrawn"].includes(app.stage);
  const at = STAGE_FLOW.indexOf(app.stage);
  return (
    <div className="space-y-1.5">
      <div className="flex gap-1">
        {STAGE_FLOW.map((st, i) => (
          <div key={st} className={`h-1.5 flex-1 rounded-full ${exited ? "bg-line" : i <= at ? "bg-seal" : "bg-line"}`} title={st} />
        ))}
      </div>
      <p className="text-sm">
        {exited ? (
          <span className="text-alarm">Application {app.stage}.</span>
        ) : (
          <>
            Stage: <b>{app.stage}</b>
            {app.offer?.ctc && <> - offer {app.offer.ctc} LPA</>}
          </>
        )}
      </p>
    </div>
  );
}

interface DriveRow {
  drive: { id: string; company: string; roleTitle: string; date: string };
  decision: { id: string; eligible: boolean; ruleVersion: number; reasons: Reason[]; overrideReason: string | null };
  appeal: { id: string; status: "open" | "upheld" | "rejected"; officerNote?: string } | null;
}

function AppealDialog({ decisionId }: { decisionId: string }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [reason, setReason] = useState("");
  const [open, setOpen] = useState(false);
  const m = useMutation({
    mutationFn: () => api("/appeals", { body: { decisionId, reason } }),
    onSuccess: () => {
      setOpen(false);
      setReason("");
      toast("Appeal filed", "success");
      qc.invalidateQueries({ queryKey: ["my-drives"] });
    },
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline">Appeal</Button>
      </DialogTrigger>
      <DialogContent title="Appeal this decision">
        <Textarea rows={4} placeholder="Why should this decision be reviewed? (min 5 characters)" value={reason} onChange={(e) => setReason(e.target.value)} />
        <div className="mt-3 flex justify-end gap-2">
          <DialogClose asChild>
            <Button variant="outline">Cancel</Button>
          </DialogClose>
          <Button disabled={reason.trim().length < 5 || m.isPending} onClick={() => m.mutate()}>
            Submit appeal
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default function StudentDrives() {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ["my-drives"], queryFn: () => api<{ drives: DriveRow[] }>("/me/drives") });
  const apps = useQuery({ queryKey: ["my-applications"], queryFn: () => api<{ applications: Application[] }>("/me/applications") });
  const apply = useMutation({
    mutationFn: (driveId: string) => api("/me/applications", { body: { driveId } }),
    onSuccess: () => {
      toast("Applied. The placement officer will review your application.", "success");
      qc.invalidateQueries({ queryKey: ["my-applications"] });
    },
  });
  if (q.isLoading) return <Loading />;
  if (!q.data?.drives.length) return <Empty>No drives scheduled yet.</Empty>;
  return (
    <>
      {q.data.drives.map(({ drive, decision, appeal }) => (
        <Card key={drive.id}>
          <CardHeader className="flex flex-wrap items-center gap-2">
            <CardTitle>
              {drive.company} - {drive.roleTitle}
            </CardTitle>
            <span className="text-sm text-slate-500">{fmtDate(drive.date)}</span>
            <Badge tone={decision.eligible ? "green" : "red"}>{decision.eligible ? "Eligible" : "Not eligible"}</Badge>
            <Badge>rule v{decision.ruleVersion}</Badge>
            {decision.overrideReason && <Badge tone="blue">{decision.overrideReason.replace("_", " ")}</Badge>}
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <ul className="space-y-1">
              {decision.reasons.map((r) => (
                <li key={r.ruleId} className={r.passed ? "text-green-700" : "font-medium text-red-700"}>
                  {r.passed ? "✓" : "✗"} {r.message}
                </li>
              ))}
            </ul>
            {appeal && (
              <p className="text-slate-600">
                Appeal: <b>{appeal.status}</b>
                {appeal.officerNote && ` - ${appeal.officerNote}`}
              </p>
            )}
            {!decision.eligible && appeal?.status !== "open" && <AppealDialog decisionId={decision.id} />}
            {(() => {
              const mine = apps.data?.applications.find((a) => a.driveId === drive.id);
              if (mine) return <StageTracker app={mine} />;
              return decision.eligible ? (
                <Button variant="seal" disabled={apply.isPending} onClick={() => apply.mutate(drive.id)}>
                  Apply to this drive
                </Button>
              ) : null;
            })()}
          </CardContent>
        </Card>
      ))}
    </>
  );
}
