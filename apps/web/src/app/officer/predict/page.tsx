"use client";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/components/providers";
import { api } from "@/lib/api";
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Empty, Loading, Stat, Table, Td, Th } from "@/components/ui/primitives";

interface Row {
  id: string;
  name: string;
  branch?: string;
  probability: number;
  atRisk: boolean;
  factors: Array<{ feature: string; label: string; effect: number }>;
  status: "none" | "pending" | "confirmed" | "dismissed";
  needsTargetRole: boolean;
}
interface Batch {
  model: { trainedOn: number; accuracy: number; threshold: number; features: string[]; excluded: string[] };
  batch: { students: number; likelyPlacementRate: number | null; atRisk: number };
  students: Row[];
}

const STATUS_TONE = { none: "gray", pending: "orange", confirmed: "red", dismissed: "blue" } as const;
const STATUS_LABEL = { none: "Not reviewed", pending: "Awaiting your review", confirmed: "Confirmed, mentor assigned", dismissed: "Dismissed" };

export default function PredictPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const [all, setAll] = useState(false);
  const q = useQuery({ queryKey: ["predict"], queryFn: () => api<Batch>("/predict/batch") });
  const flag = useMutation({
    mutationFn: (ids: string[]) => api<{ created: number }>("/predict/flag", { body: { userIds: ids } }),
    onSuccess: (r) => {
      toast(`${r.created} suggestion(s) sent to Approvals. Nothing is visible to students until you confirm.`, "success");
      qc.invalidateQueries({ queryKey: ["predict"] });
      qc.invalidateQueries({ queryKey: ["approvals"] });
    },
  });

  if (q.isLoading) return <Loading />;
  if (!q.data) return null;
  const d = q.data;
  const rows = all ? d.students : d.students.filter((s) => s.atRisk);
  const unflagged = rows.filter((s) => s.status === "none").map((s) => s.id);

  return (
    <>
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="Likely batch placement" value={d.batch.likelyPlacementRate === null ? "n/a" : `${Math.round(d.batch.likelyPlacementRate * 100)}%`} hint="Average predicted likelihood across current students" />
        <Stat label="Students flagged as possibly at risk" value={d.batch.atRisk} hint={`Likelihood under ${Math.round(d.model.threshold * 100)}%`} />
        <Stat label="Model accuracy on past batch" value={`${Math.round(d.model.accuracy * 100)}%`} hint={`Trained on ${d.model.trainedOn} past-batch outcomes`} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>How this works</CardTitle>
        </CardHeader>
        <CardContent className="space-y-1 text-sm text-claim">
          <p>A small logistic regression learns from the previous batch. Inputs: {d.model.features.join(", ")}.</p>
          <p>
            Never used: {d.model.excluded.join(" and ")}. The model only suggests. You confirm or dismiss each student in Approvals, and students are shown a support plan, never a score.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Students to review</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <Button disabled={flag.isPending || unflagged.length === 0} onClick={() => flag.mutate(unflagged.slice(0, 100))}>
              Send {unflagged.length} to Approvals for review
            </Button>
            <Button variant="outline" onClick={() => setAll(!all)}>
              {all ? "Show only possibly at risk" : "Show all students"}
            </Button>
          </div>
          {rows.length === 0 ? (
            <Empty>No students under the threshold.</Empty>
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>Student</Th>
                  <Th>Branch</Th>
                  <Th>Likelihood</Th>
                  <Th>What pulls it down</Th>
                  <Th>Review</Th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, 60).map((s) => (
                  <tr key={s.id}>
                    <Td>{s.name}</Td>
                    <Td>{s.branch}</Td>
                    <Td>{Math.round(s.probability * 100)}%</Td>
                    <Td className="max-w-xs text-xs">
                      {s.factors.map((f) => f.label).join(", ") || "-"}
                      {s.needsTargetRole && <span className="block text-claim">No target role set</span>}
                    </Td>
                    <Td>
                      <Badge tone={STATUS_TONE[s.status]}>{STATUS_LABEL[s.status]}</Badge>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </CardContent>
      </Card>
    </>
  );
}
