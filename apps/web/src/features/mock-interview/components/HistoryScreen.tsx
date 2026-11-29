"use client";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { type SessionView } from "@/features/mock-interview/schemas/types";
import { errorText } from "@/features/mock-interview/format";
import { fmtDate } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/shared/EmptyState";
import { PageHeader } from "@/components/shared/PageHeader";
import { Table, Td, Th } from "@/components/ui/table";
import { useToast } from "@/components/providers";
import { Skeleton } from "@/features/mock-interview/components/bits";
import { nextHref } from "@/features/mock-interview/components/Steps";

const STATE_LABEL: Record<string, [string, "unverified" | "progress" | "verified" | "attention" | "blocked"]> = {
  COMPLETED: ["Completed", "verified"], ABANDONED: ["Abandoned", "unverified"], EXPIRED: ["Expired", "unverified"], FAILED: ["Needs retry", "blocked"], INTERRUPTED: ["Interrupted", "attention"],
};

export function HistoryScreen() {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ["aimock", "sessions"], queryFn: () => api<{ sessions: SessionView[] }>("/aimock/sessions") });
  const del = useMutation({
    mutationFn: (id: string) => api(`/aimock/sessions/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      toast("Attempt and its data deleted", "success");
      qc.invalidateQueries({ queryKey: ["aimock"] });
    },
    onError: (e) => toast(errorText(e)),
  });
  return (
    <div className="space-y-5">
      <PageHeader title="Previous attempts" hint="Every mock interview you have started. Deleting an attempt removes its questions, code, transcript and report.">
        <Button asChild variant="outline"><Link href="/student/practice">Back to dashboard</Link></Button>
      </PageHeader>
      <Card>
        <CardContent>
          {q.isLoading ? <Skeleton className="h-32" /> : !q.data?.sessions.length ? <EmptyState compact title="No attempts yet." /> : (
            <Table>
              <thead><tr><Th>Started</Th><Th>Role</Th><Th>Difficulty</Th><Th>Status</Th><Th><span className="sr-only">Actions</span></Th></tr></thead>
              <tbody>
                {q.data.sessions.map((s) => {
                  const [label, tone] = STATE_LABEL[s.state] ?? ["In progress", "progress"];
                  return (
                    <tr key={s.id}>
                      <Td>{fmtDate(s.createdAt)}</Td>
                      <Td>{s.config.role}</Td>
                      <Td className="capitalize">{s.config.difficulty}</Td>
                      <Td><Badge variant={tone}>{label}</Badge></Td>
                      <Td className="whitespace-nowrap text-right">
                        {s.state === "COMPLETED" ? <Link className="text-evid underline underline-offset-2" href={`/student/practice/${s.id}/report`}>Open report</Link> : s.active ? <Link className="text-evid underline underline-offset-2" href={nextHref(s) === `/student/practice/${s.id}` ? nextHref(s) : `/student/practice/${s.id}`}>Open</Link> : null}
                        {!s.active || s.state === "FAILED" ? (
                          <Button variant="link" size="sm" className="ml-3 text-blocked" disabled={del.isPending} onClick={() => confirm("Delete this attempt and everything stored for it? This cannot be undone.") && del.mutate(s.id)}>Delete</Button>
                        ) : null}
                      </Td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
