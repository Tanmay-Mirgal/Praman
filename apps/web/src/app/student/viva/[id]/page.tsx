"use client";
import { useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Loading, Textarea } from "@/components/ui/primitives";

interface Viva {
  _id: string;
  status: "generated" | "answered" | "graded" | "passed_pending_review" | "failed" | "needs_review";
  snippets: Array<{ filePath: string; commitSha: string; text: string }>;
  questions: Array<{ id: string; text: string; snippetIndex: number }>;
  answers: Array<{ questionId: string; text: string }>;
  grades: Array<{ questionId: string; score: number; quotes: string[]; confidence: number; rationale: string; quoteValid: boolean }>;
}

const STATUS_TEXT: Record<Viva["status"], string> = {
  generated: "Answer all 5 questions about your own code.",
  answered: "Grading...",
  graded: "Graded.",
  passed_pending_review: "Passed. Waiting for an officer or mentor to approve - then your skill becomes verified.",
  needs_review: "Some grades were low-confidence or had invalid quotes, so a human will review them.",
  failed: "Not passed this time. Your skill state is unchanged and you can retry later.",
};

export default function VivaPage() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const q = useQuery({ queryKey: ["viva", id], queryFn: () => api<{ viva: Viva }>(`/viva/${id}`) });
  const submit = useMutation({
    mutationFn: () =>
      api<{ viva: Viva }>(`/viva/${id}/answer`, {
        body: { answers: q.data!.viva.questions.map((x) => ({ questionId: x.id, text: answers[x.id] ?? "" })) },
      }),
    onSuccess: (r) => qc.setQueryData(["viva", id], r),
  });

  if (q.isLoading || !q.data) return <Loading />;
  const v = q.data.viva;
  const complete = v.questions.every((x) => (answers[x.id] ?? "").trim().length > 0);
  const total = v.grades.reduce((s, g) => s + (g.quoteValid ? g.score : 0), 0);

  return (
    <>
      <Card>
        <CardHeader className="flex items-center gap-2">
          <CardTitle>Defend your repo</CardTitle>
          <Badge tone={v.status === "failed" ? "red" : v.status === "generated" ? "blue" : "green"}>{v.status.replace(/_/g, " ")}</Badge>
        </CardHeader>
        <CardContent className="text-sm text-slate-600">
          {STATUS_TEXT[v.status]}
          {v.grades.length > 0 && <span className="ml-2 font-medium text-slate-900">Score: {total}/15</span>}
          <div className="mt-2">
            <Link href="/student" className="underline">
              Back to skills
            </Link>
          </div>
        </CardContent>
      </Card>

      {v.questions.map((qn, i) => {
        const grade = v.grades.find((g) => g.questionId === qn.id);
        const snippet = v.snippets[qn.snippetIndex];
        const saved = v.answers.find((a) => a.questionId === qn.id)?.text;
        return (
          <Card key={qn.id}>
            <CardHeader>
              <CardTitle>
                Q{i + 1}. {qn.text}
              </CardTitle>
              {snippet && <p className="mt-1 font-mono text-xs text-slate-500">{snippet.filePath}</p>}
            </CardHeader>
            <CardContent className="space-y-2">
              {snippet && (
                <details>
                  <summary className="cursor-pointer text-xs text-slate-600">Show code snippet</summary>
                  <pre className="mt-1 max-h-64 overflow-auto rounded bg-slate-900 p-2 text-xs text-slate-100">{snippet.text}</pre>
                </details>
              )}
              {v.status === "generated" ? (
                <Textarea
                  rows={4}
                  placeholder="Explain in your own words..."
                  value={answers[qn.id] ?? ""}
                  onChange={(e) => setAnswers((a) => ({ ...a, [qn.id]: e.target.value }))}
                />
              ) : (
                <p className="whitespace-pre-wrap rounded bg-slate-50 p-2 text-sm">{saved}</p>
              )}
              {grade && (
                <div className="space-y-1 rounded border border-slate-200 p-2 text-sm">
                  <p>
                    Score <b>{grade.score}/3</b> · confidence {grade.confidence.toFixed(2)}{" "}
                    {!grade.quoteValid && <Badge tone="orange">invalid quote - needs review</Badge>}
                  </p>
                  <p className="text-slate-600">{grade.rationale}</p>
                  {grade.quotes.map((quote) => (
                    <blockquote key={quote} className="border-l-4 border-green-500 bg-green-50 px-2 py-1 font-mono text-xs">
                      {quote}
                    </blockquote>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        );
      })}

      {v.status === "generated" && (
        <Button disabled={!complete || submit.isPending} onClick={() => submit.mutate()}>
          {submit.isPending ? "Grading..." : "Submit answers"}
        </Button>
      )}
    </>
  );
}
