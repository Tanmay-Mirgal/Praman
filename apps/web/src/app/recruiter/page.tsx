"use client";
import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Empty, Input, Loading } from "@/components/ui/primitives";

interface Result {
  studentSkillId: string;
  student: { name: string; branch?: string; isSynthetic?: boolean };
  reason: string;
  evidence: Array<{ repoUrl: string; filePath: string; commitSha: string; commitUrl: string }>;
}

export default function RecruiterPage() {
  const [input, setInput] = useState("");
  const [skill, setSkill] = useState("");
  const q = useQuery({
    queryKey: ["recruiter", skill],
    queryFn: () => api<{ skill: string | null; results: Result[] }>(`/recruiter/search?skill=${encodeURIComponent(skill)}`),
    enabled: skill.length > 0,
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setSkill(input.trim());
  };

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Search verified skills</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={submit} className="flex gap-2">
            <Input placeholder="e.g. Java, SQL, React" value={input} onChange={(e) => setInput(e.target.value)} />
            <Button type="submit">Search</Button>
          </form>
          <p className="mt-2 text-xs text-slate-500">Only verified skills are shown. Claimed skills are never visible.</p>
        </CardContent>
      </Card>
      {q.isLoading && <Loading />}
      {q.data && q.data.results.length === 0 && <Empty>No students with a verified {skill}.</Empty>}
      {q.data?.results.map((r) => (
        <Card key={r.studentSkillId}>
          <CardContent className="space-y-1 text-sm">
            <div className="flex items-center gap-2">
              <b>{r.student.name}</b>
              {r.student.branch && <span className="text-slate-500">{r.student.branch}</span>}
              <Badge tone="green">verified {q.data?.skill}</Badge>
              {r.student.isSynthetic && <Badge>synthetic</Badge>}
            </div>
            <p className="text-slate-600">{r.reason}</p>
            {r.evidence.length === 0 ? (
              <p className="text-xs text-slate-500">Verified by mentor attestation (no repo evidence).</p>
            ) : (
              <ul className="text-xs">
                {r.evidence.map((e) => (
                  <li key={e.filePath + e.commitSha}>
                    <a className="underline" href={e.repoUrl} target="_blank" rel="noreferrer">
                      {e.repoUrl.replace("https://github.com/", "")}
                    </a>{" "}
                    / {e.filePath} @{" "}
                    <a className="font-mono underline" href={e.commitUrl} target="_blank" rel="noreferrer">
                      {e.commitSha.slice(0, 7)}
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      ))}
    </>
  );
}
