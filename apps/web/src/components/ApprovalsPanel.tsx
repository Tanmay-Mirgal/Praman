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
        ) : (
          <p>
            <b>{String(p.studentName ?? "Student")}</b> - {String(p.skillLabel ?? "skill")}
            {typeof p.total === "number" && ` - score ${p.total}/${String(p.outOf ?? 15)}`}
            {typeof p.reason === "string" && <span className="block text-orange-700">{p.reason}</span>}
            {typeof p.note === "string" && <span className="block text-slate-600">Mentor note: {p.note}</span>}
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
