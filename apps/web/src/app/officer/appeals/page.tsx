"use client";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type Reason } from "@/lib/api";
import { fmtDate } from "@/lib/utils";
import { useToast } from "@/components/providers";
import { Badge, Button, Card, CardContent, Empty, Input, Loading } from "@/components/ui/primitives";

interface Appeal {
  _id: string;
  status: "open" | "upheld" | "rejected";
  reason: string;
  officerNote?: string;
  createdAt: string;
  studentName?: string;
  drive?: { company: string; roleTitle: string };
  decision?: { ruleVersion: number; reasons: Reason[] };
}

function Row({ a }: { a: Appeal }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [note, setNote] = useState("");
  const decide = useMutation({
    mutationFn: (uphold: boolean) => api(`/appeals/${a._id}/decide`, { body: { uphold, note } }),
    onSuccess: () => {
      toast("Appeal decided", "success");
      qc.invalidateQueries({ queryKey: ["appeals"] });
      qc.invalidateQueries({ queryKey: ["metrics"] });
    },
  });
  return (
    <Card>
      <CardContent className="space-y-2 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <b>{a.studentName}</b>
          <span>
            {a.drive?.company} - {a.drive?.roleTitle}
          </span>
          <Badge tone={a.status === "open" ? "orange" : a.status === "upheld" ? "green" : "red"}>{a.status}</Badge>
          <span className="text-slate-500">{fmtDate(a.createdAt)}</span>
          {a.decision && <Badge>rule v{a.decision.ruleVersion}</Badge>}
        </div>
        <ul className="text-xs text-red-700">
          {a.decision?.reasons.filter((r) => !r.passed).map((r) => <li key={r.ruleId}>✗ {r.message}</li>)}
        </ul>
        <p>
          <i>&ldquo;{a.reason}&rdquo;</i>
        </p>
        {a.status === "open" ? (
          <div className="flex flex-wrap gap-2">
            <Input className="max-w-sm" placeholder="Note (required)" value={note} onChange={(e) => setNote(e.target.value)} />
            <Button disabled={!note.trim() || decide.isPending} onClick={() => decide.mutate(true)}>
              Uphold
            </Button>
            <Button variant="outline" disabled={!note.trim() || decide.isPending} onClick={() => decide.mutate(false)}>
              Reject
            </Button>
          </div>
        ) : (
          <p className="text-slate-600">Officer note: {a.officerNote}</p>
        )}
      </CardContent>
    </Card>
  );
}

export default function AppealsPage() {
  const q = useQuery({ queryKey: ["appeals"], queryFn: () => api<{ appeals: Appeal[] }>("/appeals") });
  if (q.isLoading) return <Loading />;
  if (!q.data?.appeals.length) return <Empty>No appeals.</Empty>;
  return <div className="space-y-2">{q.data.appeals.map((a) => <Row key={a._id} a={a} />)}</div>;
}
