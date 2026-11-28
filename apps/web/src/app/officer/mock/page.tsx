"use client";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/components/providers";
import { api } from "@/lib/api";
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Empty, Input, Loading, Stat, Table, Td, Th } from "@/components/ui/primitives";

interface Reports {
  attempts: number;
  students: number;
  averages: { aptitude: number | null; machine: number | null; interview: number | null; overall: number | null };
  topWeakTopics: Array<{ topic: string; students: number }>;
  needsHelp: Array<{ id: string; name: string; branch: string; percent: number; weakTopics: string[] }>;
  improvement: Array<{ id: string; name: string; first: number; latest: number }>;
}
interface Bank {
  items: Array<{ _id: string; kind: string; topic: string; text: string; options: string[]; answerIndex?: number; status: string; tests?: unknown[] }>;
  counts: { aptitude: number; machine: number };
}
const pct = (v: number | null) => (v === null ? "n/a" : `${v.toFixed(0)}%`);

export default function OfficerMock() {
  const qc = useQueryClient();
  const toast = useToast();
  const rep = useQuery({ queryKey: ["mock-reports"], queryFn: () => api<Reports>("/mock/reports") });
  const bank = useQuery({ queryKey: ["mock-bank"], queryFn: () => api<Bank>("/mock/bank") });
  const [f, setF] = useState({ topic: "", text: "", o0: "", o1: "", o2: "", o3: "", answerIndex: "0" });
  const [showAll, setShowAll] = useState(false);

  const add = useMutation({
    mutationFn: () =>
      api("/mock/bank", { body: { topic: f.topic, text: f.text, options: [f.o0, f.o1, f.o2, f.o3], answerIndex: Number(f.answerIndex) } }),
    onSuccess: () => {
      toast("Question added to the bank.", "success");
      setF({ topic: "", text: "", o0: "", o1: "", o2: "", o3: "", answerIndex: "0" });
      qc.invalidateQueries({ queryKey: ["mock-bank"] });
    },
  });
  const toggle = useMutation({
    mutationFn: (v: { id: string; status: string }) => api(`/mock/bank/${v.id}`, { method: "PATCH", body: { status: v.status } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["mock-bank"] }),
  });

  const items = bank.data?.items ?? [];
  const shown = showAll ? items : items.slice(0, 10);

  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Completed attempts" value={rep.data?.attempts ?? "-"} hint={`${rep.data?.students ?? 0} students`} />
        <Stat label="Aptitude average" value={pct(rep.data?.averages.aptitude ?? null)} />
        <Stat label="Machine test average" value={pct(rep.data?.averages.machine ?? null)} />
        <Stat label="Interview average" value={pct(rep.data?.averages.interview ?? null)} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Most common weak topics</CardTitle>
          </CardHeader>
          <CardContent>
            {rep.isLoading && <Loading />}
            {rep.data && rep.data.topWeakTopics.length === 0 && <Empty>No completed attempts yet.</Empty>}
            {rep.data && rep.data.topWeakTopics.length > 0 && (
              <Table>
                <thead>
                  <tr>
                    <Th>Topic</Th>
                    <Th>Students</Th>
                  </tr>
                </thead>
                <tbody>
                  {rep.data.topWeakTopics.map((t) => (
                    <tr key={t.topic}>
                      <Td>{t.topic}</Td>
                      <Td>{t.students}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Before and after retakes</CardTitle>
          </CardHeader>
          <CardContent>
            {rep.data && rep.data.improvement.length === 0 ? (
              <Empty>No student has retaken the mock drive yet.</Empty>
            ) : (
              <Table>
                <thead>
                  <tr>
                    <Th>Student</Th>
                    <Th>First</Th>
                    <Th>Latest</Th>
                    <Th>Change</Th>
                  </tr>
                </thead>
                <tbody>
                  {rep.data?.improvement.slice(0, 10).map((s) => (
                    <tr key={s.id}>
                      <Td>{s.name}</Td>
                      <Td>{s.first}%</Td>
                      <Td>{s.latest}%</Td>
                      <Td className={s.latest >= s.first ? "text-seal" : "text-alarm"}>
                        {s.latest >= s.first ? "+" : ""}
                        {s.latest - s.first}
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Students who need help (latest score under 45%)</CardTitle>
        </CardHeader>
        <CardContent>
          {rep.data && rep.data.needsHelp.length === 0 ? (
            <Empty>Nobody is below the threshold.</Empty>
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>Student</Th>
                  <Th>Branch</Th>
                  <Th>Score</Th>
                  <Th>Weak topics</Th>
                </tr>
              </thead>
              <tbody>
                {rep.data?.needsHelp.map((s) => (
                  <tr key={s.id}>
                    <Td>{s.name}</Td>
                    <Td>{s.branch}</Td>
                    <Td>{s.percent}%</Td>
                    <Td>{s.weakTopics.join(", ") || "-"}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            Question bank ({bank.data?.counts.aptitude ?? 0} aptitude, {bank.data?.counts.machine ?? 0} coding)
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-claim">
            Each student draws a different 30-question set from the approved aptitude questions. Switch a question to pending to retire it. AI interview questions are never stored here; they appear in Approvals for review.
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            <Input placeholder="Topic (e.g. sql)" value={f.topic} onChange={(e) => setF({ ...f, topic: e.target.value })} />
            <Input placeholder="Question" value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })} />
            {(["o0", "o1", "o2", "o3"] as const).map((k, i) => (
              <Input key={k} placeholder={`Option ${i + 1}`} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
            ))}
            <label className="flex items-center gap-2 text-sm">
              Correct option
              <select className="rounded-lg border border-line bg-white px-2 py-1" value={f.answerIndex} onChange={(e) => setF({ ...f, answerIndex: e.target.value })}>
                {[0, 1, 2, 3].map((n) => (
                  <option key={n} value={n}>
                    {n + 1}
                  </option>
                ))}
              </select>
            </label>
            <Button
              disabled={add.isPending || !f.topic || f.text.length < 5 || !f.o0 || !f.o1 || !f.o2 || !f.o3}
              onClick={() => add.mutate()}
            >
              Add question
            </Button>
          </div>
          <Table>
            <thead>
              <tr>
                <Th>Type</Th>
                <Th>Topic</Th>
                <Th>Question</Th>
                <Th>Status</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {shown.map((q) => (
                <tr key={q._id}>
                  <Td>{q.kind}</Td>
                  <Td>{q.topic}</Td>
                  <Td className="max-w-md">{q.text}</Td>
                  <Td>
                    <Badge tone={q.status === "approved" ? "green" : "gray"}>{q.status}</Badge>
                  </Td>
                  <Td>
                    {q.kind === "aptitude" && (
                      <Button variant="ghost" onClick={() => toggle.mutate({ id: q._id, status: q.status === "approved" ? "pending" : "approved" })}>
                        {q.status === "approved" ? "Retire" : "Approve"}
                      </Button>
                    )}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
          {items.length > 10 && (
            <Button variant="outline" onClick={() => setShowAll(!showAll)}>
              {showAll ? "Show fewer" : `Show all ${items.length}`}
            </Button>
          )}
        </CardContent>
      </Card>
    </>
  );
}
