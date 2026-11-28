"use client";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { useToast } from "@/components/providers";
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Loading, Table, Td, Th } from "@/components/ui/primitives";

interface Entry {
  _id: string;
  seq: number;
  actor: string;
  action: string;
  payload: unknown;
  hash: string;
}
interface Verify {
  valid: boolean;
  brokenAtSeq?: number;
}

export default function AuditPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const [page, setPage] = useState(1);
  const [aiOnly, setAiOnly] = useState(false);
  const [result, setResult] = useState<Verify | null>(null);
  const q = useQuery({
    queryKey: ["audit", page, aiOnly],
    queryFn: () => api<{ items: Entry[]; total: number; limit: number }>(`/audit?page=${page}&limit=25${aiOnly ? "&prefix=agent." : ""}`),
  });
  const verify = useMutation({ mutationFn: () => api<Verify>("/audit/verify"), onSuccess: setResult });
  const tamper = useMutation({
    mutationFn: () => api<{ tampered: { seq: number } | null }>("/audit/demo-tamper", { body: {} }),
    onSuccess: (r) => {
      toast(r.tampered ? `Edited the payload of entry #${r.tampered.seq} directly in Mongo` : "Nothing to tamper", "success");
      setResult(null);
      qc.invalidateQueries({ queryKey: ["audit"] });
    },
  });
  const pages = q.data ? Math.max(1, Math.ceil(q.data.total / q.data.limit)) : 1;

  return (
    <Card>
      <CardHeader className="flex flex-wrap items-center gap-2">
        <CardTitle>Audit log (hash chain)</CardTitle>
        <Button onClick={() => verify.mutate()} disabled={verify.isPending}>
          Verify chain
        </Button>
        <Button variant="destructive" onClick={() => tamper.mutate()} disabled={tamper.isPending}>
          Tamper (demo)
        </Button>
        <Button
          variant={aiOnly ? "default" : "outline"}
          onClick={() => {
            setAiOnly((v) => !v);
            setPage(1);
          }}
        >
          {aiOnly ? "Showing AI activity" : "AI activity only"}
        </Button>
        {result && (
          <Badge tone={result.valid ? "green" : "red"}>
            {result.valid ? "Chain valid" : `Chain broken at seq ${result.brokenAtSeq}`}
          </Badge>
        )}
      </CardHeader>
      <CardContent>
        {q.isLoading && <Loading />}
        {q.data && (
          <>
            <Table>
              <thead>
                <tr>
                  <Th>#</Th>
                  <Th>Actor</Th>
                  <Th>Action</Th>
                  <Th>Payload</Th>
                  <Th>Hash</Th>
                </tr>
              </thead>
              <tbody>
                {q.data.items.map((e) => (
                  <tr key={e._id} className={result?.brokenAtSeq === e.seq ? "bg-red-50" : ""}>
                    <Td>{e.seq}</Td>
                    <Td className="font-mono text-xs">{e.actor.slice(-6)}</Td>
                    <Td>{e.action}</Td>
                    <Td className="max-w-xs break-all font-mono text-xs">{JSON.stringify(e.payload)}</Td>
                    <Td className="font-mono text-xs">{e.hash.slice(0, 10)}…</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
            <div className="mt-3 flex items-center gap-2 text-sm">
              <Button variant="outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                Prev
              </Button>
              <span>
                Page {page} / {pages}
              </span>
              <Button variant="outline" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>
                Next
              </Button>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
