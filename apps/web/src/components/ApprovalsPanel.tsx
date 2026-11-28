"use client";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type ApprovalItem } from "@/lib/api";
import { fmtDate } from "@/lib/utils";
import { Badge, Button, Card, CardContent, Empty, Input, Loading, Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/primitives";

const KIND_LABEL: Record<ApprovalItem["kind"], string> = {
  viva_grade: "Viva passed",
  low_confidence: "Needs review",
  attestation: "Mentor attestation",
  jd_skills: "JD skills",
  interview_questions: "AI interview questions",
  at_risk_review: "At-risk suggestion",
  drive_slot: "Drive slot from email",
};

function Item({ item }: { item: ApprovalItem }) {
  const qc = useQueryClient();
  const [note, setNote] = useState("");
  const decide = useMutation({
    mutationFn: (approve: boolean) => api(`/approvals/${item._id}/decide`, { body: { approve, note: note || undefined } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["approvals"] });
      qc.invalidateQueries({ queryKey: ["metrics"] });
    },
  });
  const p = item.payload;
  return (
    <Card>
      <CardContent className="space-y-2 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={item.kind === "low_confidence" ? "orange" : "blue"}>{KIND_LABEL[item.kind]}</Badge>
          <span className="text-slate-500">{fmtDate(item.createdAt)}</span>
          {item.status !== "pending" && <Badge tone={item.status === "approved" ? "green" : "red"}>{item.status}</Badge>}
        </div>
        {item.kind === "jd_skills" ? (
          <p>
            <b>{String(p.jdTitle)}</b>: {(p.skills as string[] | undefined)?.join(", ") || "no catalog skills found"}
          </p>
        ) : item.kind === "interview_questions" ? (
          <div>
            <p>
              <b>{String(p.studentName ?? "Student")}</b> mock interview for {String(p.roleTitle ?? "a role")}. Check the AI questions are fair and on topic.
            </p>
            <ol className="mt-1 list-decimal space-y-0.5 pl-5 text-slate-600">
              {(p.questions as Array<{ text: string }> | undefined)?.map((q, i) => <li key={i}>{q.text}</li>)}
            </ol>
          </div>
        ) : item.kind === "at_risk_review" ? (
          <p>
            <b>{String(p.studentName ?? "Student")}</b> may need support (model estimate {typeof p.probability === "number" ? `${Math.round(p.probability * 100)}%` : "n/a"} placement likelihood).
            <span className="block text-slate-600">Main factors: {(p.factors as string[] | undefined)?.join(", ") || "none listed"}</span>
            <span className="block text-claim">Approve to confirm and assign a mentor. Reject to dismiss. The student sees nothing until you confirm.</span>
          </p>
        ) : item.kind === "drive_slot" ? (
          <p>
            <b>{String(p.company ?? "Company")}</b> proposed <b>{String(p.date ?? "")}</b>
            {typeof p.clash === "string" && <span className="block text-orange-700">Clash: {p.clash}</span>}
            <span className="block text-claim">Approve to create the drive on that date.</span>
          </p>
        ) : (
          <p>
            <b>{String(p.studentName ?? "Student")}</b> - {String(p.skillLabel ?? "skill")}
            {typeof p.total === "number" && ` - score ${p.total}/${String(p.outOf ?? 15)}`}
            {typeof p.reason === "string" && <span className="block text-orange-700">{p.reason}</span>}
            {typeof p.note === "string" && <span className="block text-slate-600">Mentor note: {p.note}</span>}
          </p>
        )}
        {item.skillInsight && item.skillInsight.confidence !== null && (
          <p className="text-xs text-claim">
            Evidence confidence {Math.round(item.skillInsight.confidence * 100)}%
            {item.skillInsight.flags.length > 0 && <span className="ml-2 text-lapse">Needs a closer look: {item.skillInsight.flags.map((f) => f.label).join("; ")}</span>}
          </p>
        )}
        {item.status === "pending" ? (
          <div className="flex flex-wrap gap-2">
            <Input className="max-w-xs" placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
            <Button disabled={decide.isPending} onClick={() => decide.mutate(true)}>
              Approve
            </Button>
            <Button variant="outline" disabled={decide.isPending} onClick={() => decide.mutate(false)}>
              Reject
            </Button>
          </div>
        ) : (
          item.note && <p className="text-slate-600">Note: {item.note}</p>
        )}
      </CardContent>
    </Card>
  );
}

function List({ status }: { status: "pending" | "approved" | "rejected" }) {
  const q = useQuery({
    queryKey: ["approvals", status],
    queryFn: () => api<{ items: ApprovalItem[] }>(`/approvals?status=${status}`),
  });
  if (q.isLoading) return <Loading />;
  if (!q.data?.items.length) return <Empty>Nothing {status}.</Empty>;
  return <div className="space-y-2">{q.data.items.map((i) => <Item key={i._id} item={i} />)}</div>;
}

export function ApprovalsPanel() {
  return (
    <Tabs defaultValue="pending">
      <TabsList>
        <TabsTrigger value="pending">Pending</TabsTrigger>
        <TabsTrigger value="approved">Approved</TabsTrigger>
        <TabsTrigger value="rejected">Rejected</TabsTrigger>
      </TabsList>
      {(["pending", "approved", "rejected"] as const).map((s) => (
        <TabsContent key={s} value={s}>
          <List status={s} />
        </TabsContent>
      ))}
    </Tabs>
  );
}
