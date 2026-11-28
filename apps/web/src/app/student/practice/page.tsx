"use client";
import { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/components/providers";
import { api } from "@/lib/api";
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Empty, Loading, Table, Td, Textarea, Th } from "@/components/ui/primitives";

interface Report {
  rounds: Record<"aptitude" | "machine" | "interview", { score: number; total: number } | null>;
  score: number;
  total: number;
  percent: number;
  weakTopics: string[];
  marksLost: Array<{ round: string; topic: string; lost: number }>;
  feedback: string[];
}
interface Attempt {
  id: string;
  attemptNo: number;
  roleTitle: string;
  status: "in_progress" | "completed";
  aptitude: Array<{ id: string; topic: string; text: string; options: string[] }>;
  machine: Array<{ id: string; topic: string; text: string; fnName: string; starter: string; tests: Array<{ args: unknown[]; expected: unknown }> }>;
  interview: { questions: Array<{ text: string; topic: string }> };
  done: { aptitude: boolean; machine: boolean; interview: boolean };
  report: Report | null;
}
interface Summary {
  id: string;
  attemptNo: number;
  roleTitle: string;
  status: string;
  percent: number | null;
}

// Student code runs in a Web Worker in the student's own browser, never on the server.
const WORKER_SRC = `
self.onmessage = (e) => {
  const { code, fnName, tests } = e.data;
  let passed = 0; const failures = [];
  try {
    const fn = new Function(code + "\\nreturn " + fnName + ";")();
    for (const t of tests) {
      try {
        const got = fn(...JSON.parse(JSON.stringify(t.args)));
        if (JSON.stringify(got) === JSON.stringify(t.expected)) passed++;
        else failures.push("Input " + JSON.stringify(t.args) + " expected " + JSON.stringify(t.expected) + " got " + JSON.stringify(got));
      } catch (err) { failures.push("Input " + JSON.stringify(t.args) + " threw " + String(err)); }
    }
  } catch (err) { failures.push("Code error: " + String(err)); }
  self.postMessage({ passed, failures });
};`;

function runTests(code: string, p: Attempt["machine"][number]): Promise<{ passed: number; failures: string[] }> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(new Blob([WORKER_SRC], { type: "text/javascript" }));
    const w = new Worker(url);
    const done = (r: { passed: number; failures: string[] }) => {
      clearTimeout(timer);
      w.terminate();
      URL.revokeObjectURL(url);
      resolve(r);
    };
    const timer = setTimeout(() => done({ passed: 0, failures: ["Timed out after 3 seconds. Check for an infinite loop."] }), 3000);
    w.onmessage = (e) => done(e.data);
    w.onerror = (e) => done({ passed: 0, failures: [e.message] });
    w.postMessage({ code, fnName: p.fnName, tests: p.tests });
  });
}

function RoundOne({ a, onDone }: { a: Attempt; onDone: () => void }) {
  const [answers, setAnswers] = useState<Array<number | null>>(() => a.aptitude.map(() => null));
  const submit = useMutation({ mutationFn: () => api(`/mock/attempts/${a.id}/aptitude`, { body: { answers } }), onSuccess: onDone });
  const answered = answers.filter((x) => x !== null).length;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Round 1: Aptitude ({answered} of {a.aptitude.length} answered)</CardTitle>
      </CardHeader>
      <CardContent className="space-y-5">
        {a.aptitude.map((q, i) => (
          <fieldset key={q.id} className="space-y-1">
            <legend className="text-sm">
              <span className="mr-2 text-claim">{i + 1}.</span>
              {q.text} <Badge>{q.topic}</Badge>
            </legend>
            <div className="grid gap-1 sm:grid-cols-2">
              {q.options.map((o, oi) => (
                <label key={oi} className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-sm ${answers[i] === oi ? "border-seal bg-seal-soft" : "border-line"}`}>
                  <input type="radio" name={q.id} checked={answers[i] === oi} onChange={() => setAnswers((p) => p.map((v, k) => (k === i ? oi : v)))} />
                  {o}
                </label>
              ))}
            </div>
          </fieldset>
        ))}
        <Button variant="seal" disabled={submit.isPending} onClick={() => submit.mutate()}>
          Submit round 1
        </Button>
      </CardContent>
    </Card>
  );
}

function RoundTwo({ a, onDone }: { a: Attempt; onDone: () => void }) {
  const [code, setCode] = useState<Record<string, string>>(() => Object.fromEntries(a.machine.map((p) => [p.id, p.starter])));
  const [result, setResult] = useState<Record<string, { passed: number; failures: string[] }>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const submit = useMutation({
    mutationFn: () => api(`/mock/attempts/${a.id}/machine`, { body: { results: a.machine.map((p) => ({ problemId: p.id, passed: result[p.id]?.passed ?? 0 })) } }),
    onSuccess: onDone,
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Round 2: Machine test</CardTitle>
      </CardHeader>
      <CardContent className="space-y-6">
        <p className="text-sm text-claim">Your code runs in a sandboxed worker in this browser. Results are self-reported practice and never affect eligibility.</p>
        {a.machine.map((p) => (
          <div key={p.id} className="space-y-2">
            <p className="text-sm">
              {p.text} <Badge>{p.topic}</Badge>
            </p>
            <Textarea
              rows={8}
              className="font-mono text-xs"
              spellCheck={false}
              value={code[p.id]}
              onChange={(e) => setCode((c) => ({ ...c, [p.id]: e.target.value }))}
            />
            <div className="flex items-center gap-3">
              <Button
                variant="outline"
                disabled={busy === p.id}
                onClick={async () => {
                  setBusy(p.id);
                  const r = await runTests(code[p.id], p);
                  setResult((x) => ({ ...x, [p.id]: r }));
                  setBusy(null);
                }}
              >
                Run tests
              </Button>
              {result[p.id] && (
                <span className={`text-sm ${result[p.id].passed === p.tests.length ? "text-seal" : "text-lapse"}`}>
                  {result[p.id].passed} of {p.tests.length} tests pass
                </span>
              )}
            </div>
            {result[p.id]?.failures.slice(0, 3).map((f, i) => (
              <p key={i} className="font-mono text-xs text-claim">
                {f}
              </p>
            ))}
          </div>
        ))}
        <Button variant="seal" disabled={submit.isPending} onClick={() => submit.mutate()}>
          Submit round 2
        </Button>
      </CardContent>
    </Card>
  );
}

function RoundThree({ a, onDone }: { a: Attempt; onDone: () => void }) {
  const qs = a.interview.questions;
  const [answers, setAnswers] = useState<string[]>([]);
  const start = useMutation({ mutationFn: () => api(`/mock/attempts/${a.id}/interview/start`, { body: {} }), onSuccess: onDone });
  const submit = useMutation({ mutationFn: () => api(`/mock/attempts/${a.id}/interview`, { body: { answers } }), onSuccess: onDone });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Round 3: Interview for {a.roleTitle}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {qs.length === 0 ? (
          <>
            <p className="text-sm text-claim">An AI interviewer writes five questions for your target role and your skills. Answers are graded 0 to 5 each. Feedback is AI-generated and for practice only.</p>
            <Button variant="seal" disabled={start.isPending} onClick={() => start.mutate()}>
              {start.isPending ? "Preparing questions..." : "Start interview"}
            </Button>
          </>
        ) : (
          <>
            {qs.map((q, i) => (
              <div key={i} className="space-y-1">
                <p className="text-sm">
                  <span className="mr-2 text-claim">{i + 1}.</span>
                  {q.text} <Badge>{q.topic}</Badge>
                </p>
                <Textarea rows={4} value={answers[i] ?? ""} onChange={(e) => setAnswers((p) => Object.assign([...p], { [i]: e.target.value }))} />
              </div>
            ))}
            <Button variant="seal" disabled={submit.isPending} onClick={() => submit.mutate()}>
              {submit.isPending ? "Grading..." : "Submit interview"}
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function RoundBar({ label, r }: { label: string; r: { score: number; total: number } | null }) {
  const pct = r ? Math.round((r.score / r.total) * 100) : 0;
  return (
    <div>
      <div className="flex justify-between text-sm">
        <span>{label}</span>
        <span className="text-claim">{r ? `${r.score} / ${r.total}` : "skipped"}</span>
      </div>
      <div className="mt-1 h-2 rounded bg-paper">
        <div className="h-2 rounded bg-seal" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function ReportView({ r }: { r: Report }) {
  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>
            Your score: {r.score} / {r.total} ({r.percent}%)
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <RoundBar label="Aptitude" r={r.rounds.aptitude} />
          <RoundBar label="Machine test" r={r.rounds.machine} />
          <RoundBar label="Interview" r={r.rounds.interview} />
          <p className="pt-2 text-xs text-claim">Practice result. It never decides drive eligibility. It feeds your roadmap, and a topic can earn the Verified label only if it meets the published rubric (5 or more items, 70% or higher).</p>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Where you lost marks</CardTitle>
        </CardHeader>
        <CardContent>
          {r.marksLost.length === 0 ? (
            <Empty>No marks lost. Full score.</Empty>
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>Round</Th>
                  <Th>Topic</Th>
                  <Th>Marks lost</Th>
                </tr>
              </thead>
              <tbody>
                {r.marksLost.map((m, i) => (
                  <tr key={i}>
                    <Td>{m.round}</Td>
                    <Td>{m.topic}</Td>
                    <Td>{m.lost}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
          {r.feedback.length > 0 && (
            <p className="mt-3 text-xs font-medium text-claim">AI-generated interview feedback (practice only)</p>
          )}
          {r.feedback.length > 0 && (
            <ul className="mt-3 list-disc space-y-1 pl-5 text-sm">
              {r.feedback.map((f, i) => (
                <li key={i}>{f}</li>
              ))}
            </ul>
          )}
          <Button asChild variant="seal" className="mt-4">
            <Link href="/student">Back to my roadmap</Link>
          </Button>
        </CardContent>
      </Card>
    </>
  );
}

function AttemptView({ id }: { id: string }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["mock", id], queryFn: () => api<{ attempt: Attempt }>(`/mock/attempts/${id}`) });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["mock", id] });
    qc.invalidateQueries({ queryKey: ["mock-list"] });
    qc.invalidateQueries({ queryKey: ["practice"] });
    qc.invalidateQueries({ queryKey: ["roadmap"] });
    qc.invalidateQueries({ queryKey: ["profile"] });
  };
  if (!q.data) return <Loading />;
  const a = q.data.attempt;
  if (a.report) return <ReportView r={a.report} />;
  if (!a.done.aptitude) return <RoundOne a={a} onDone={refresh} />;
  if (!a.done.machine) return <RoundTwo a={a} onDone={refresh} />;
  return <RoundThree a={a} onDone={refresh} />;
}

interface PracticeSummary {
  latest: { attemptNo: number; percent: number; weakTopics: string[]; nextTask: string; feedbackLabel: string } | null;
}

function Summary() {
  const q = useQuery({ queryKey: ["practice"], queryFn: () => api<PracticeSummary>("/me/practice") });
  const l = q.data?.latest;
  if (!l) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Latest result: attempt {l.attemptNo}, {l.percent}%</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        <p>
          <b>Weak topics:</b> {l.weakTopics.length ? l.weakTopics.join(", ") : "none recorded"}
        </p>
        <p>
          <b>Next practice task:</b> {l.nextTask}
        </p>
      </CardContent>
    </Card>
  );
}

export default function MockPage() {
  const toast = useToast();
  const qc = useQueryClient();
  const [open, setOpen] = useState<string | null>(null);
  const list = useQuery({ queryKey: ["mock-list"], queryFn: () => api<{ attempts: Summary[] }>("/me/mock") });
  const start = useMutation({
    mutationFn: () => api<{ attempt: Attempt }>("/mock/start", { body: {} }),
    onSuccess: (r) => {
      setOpen(r.attempt.id);
      qc.invalidateQueries({ queryKey: ["mock-list"] });
      qc.invalidateQueries({ queryKey: ["practice"] });
      toast("Practice attempt started.", "success");
    },
  });
  const inProgress = list.data?.attempts.find((x) => x.status === "in_progress")?.id ?? null;
  const current = open ?? inProgress;

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Mock interview</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <p className="text-claim">
            A full mock drive for your target role: aptitude, coding and an AI interview round. Every student gets a different question set. It is practice only and never affects whether you can apply to a drive. To verify a single skill, use{" "}
            <Link className="underline" href="/student/skills">
              Skill tests
            </Link>
            .
          </p>
          <Button variant="seal" disabled={start.isPending || Boolean(inProgress)} onClick={() => start.mutate()}>
            {inProgress ? "Finish your current attempt first" : "Start a mock interview"}
          </Button>
        </CardContent>
      </Card>

      <Summary />

      {current && <AttemptView id={current} />}

      <Card>
        <CardHeader>
          <CardTitle>Past attempts</CardTitle>
        </CardHeader>
        <CardContent>
          {list.isLoading && <Loading />}
          {list.data && list.data.attempts.length === 0 && <Empty>No attempts yet. Start your first practice attempt above.</Empty>}
          {list.data && list.data.attempts.length > 0 && (
            <Table>
              <thead>
                <tr>
                  <Th>Attempt</Th>
                  <Th>Role</Th>
                  <Th>Status</Th>
                  <Th>Score</Th>
                  <Th />
                </tr>
              </thead>
              <tbody>
                {list.data.attempts.map((a) => (
                  <tr key={a.id}>
                    <Td>#{a.attemptNo}</Td>
                    <Td>{a.roleTitle}</Td>
                    <Td>{a.status === "completed" ? "Completed" : "In progress"}</Td>
                    <Td>{a.percent === null ? "-" : `${a.percent}%`}</Td>
                    <Td>
                      <Button variant="ghost" onClick={() => setOpen(a.id)}>
                        {a.status === "completed" ? "View report" : "Continue"}
                      </Button>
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
