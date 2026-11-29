"use client";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { errorText, type SessionView } from "@/lib/aimock";
import { fmtDate } from "@/lib/utils";
import { Badge, Button, Card, CardContent, Empty, PageHeader, Table, Td, Th } from "@/components/ui/primitives";
import { useToast } from "@/components/providers";
import { Skeleton } from "@/components/aimock/bits";
import { nextHref } from "@/components/aimock/Steps";

const STATE_LABEL: Record<string, [string, "gray" | "blue" | "green" | "orange" | "red"]> = {
  COMPLETED: ["Completed", "green"], ABANDONED: ["Abandoned", "gray"], EXPIRED: ["Expired", "gray"], FAILED: ["Needs retry", "red"], INTERRUPTED: ["Interrupted", "orange"],
};

export default function History() {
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
          {q.isLoading ? <Skeleton className="h-32" /> : !q.data?.sessions.length ? <Empty>No attempts yet.</Empty> : (
            <Table>
              <thead><tr><Th>Started</Th><Th>Role</Th><Th>Difficulty</Th><Th>Status</Th><Th><span className="sr-only">Actions</span></Th></tr></thead>
              <tbody>
                {q.data.sessions.map((s) => {
                  const [label, tone] = STATE_LABEL[s.state] ?? ["In progress", "blue"];
                  return (
                    <tr key={s.id}>
                      <Td>{fmtDate(s.createdAt)}</Td>
                      <Td>{s.config.role}</Td>
                      <Td className="capitalize">{s.config.difficulty}</Td>
                      <Td><Badge tone={tone}>{label}</Badge></Td>
                      <Td className="whitespace-nowrap text-right">
                        {s.state === "COMPLETED" ? <Link className="text-evid underline underline-offset-2" href={`/student/practice/${s.id}/report`}>Open report</Link> : s.active ? <Link className="text-evid underline underline-offset-2" href={nextHref(s) === `/student/practice/${s.id}` ? nextHref(s) : `/student/practice/${s.id}`}>Open</Link> : null}
                        {!s.active || s.state === "FAILED" ? (
                          <button className="ml-3 text-alarm underline underline-offset-2" disabled={del.isPending} onClick={() => confirm("Delete this attempt and everything stored for it? This cannot be undone.") && del.mutate(s.id)}>Delete</button>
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
