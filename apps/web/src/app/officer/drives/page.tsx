"use client";
import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { fmtDate } from "@/lib/utils";
import { useToast } from "@/components/providers";
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Empty, Input, Loading, Select } from "@/components/ui/primitives";

interface Drive {
  _id: string;
  company: string;
  roleTitle: string;
  date: string;
}

interface PipelineApp {
  id: string;
  student: { id: string; name?: string; branch?: string; cgpa?: number };
  stage: string;
  feedback: Array<{ byName?: string; text: string }>;
  offer?: { ctc?: number; status?: string };
}
interface Pipeline {
  stages: string[];
  applications: PipelineApp[];
}

const NEXT: Record<string, string[]> = {
  applied: ["shortlisted", "rejected", "withdrawn"],
  shortlisted: ["interviewed", "rejected", "withdrawn"],
  interviewed: ["offered", "rejected", "withdrawn"],
  offered: ["joined", "rejected", "withdrawn"],
  joined: [],
  rejected: [],
  withdrawn: [],
};
const STAGE_TONE: Record<string, "gray" | "blue" | "green" | "orange" | "red"> = {
  applied: "gray",
  shortlisted: "blue",
  interviewed: "blue",
  offered: "orange",
  joined: "green",
  rejected: "red",
  withdrawn: "red",
};

function AppRow({ a, driveId }: { a: PipelineApp; driveId: string }) {
  const qc = useQueryClient();
  const toast = useToast();
  const options = NEXT[a.stage] ?? [];
  const [stage, setStage] = useState("");
  const [ctc, setCtc] = useState("");
  const [note, setNote] = useState("");
  const advance = useMutation({
    mutationFn: () => api(`/applications/${a.id}/advance`, { body: { stage, note: note || undefined, ctc: stage === "offered" ? Number(ctc) : undefined } }),
    onSuccess: () => {
      toast(`${a.student.name}: moved to ${stage}`, "success");
      setStage("");
      setNote("");
      setCtc("");
      qc.invalidateQueries({ queryKey: ["pipeline", driveId] });
      qc.invalidateQueries({ queryKey: ["metrics"] });
    },
  });
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line/60 py-3 text-sm last:border-0">
      <span className="min-w-36 font-medium">{a.student.name}</span>
      <span className="text-claim">
        {a.student.branch} {a.student.cgpa !== undefined && `- CGPA ${a.student.cgpa}`}
      </span>
      <Badge tone={STAGE_TONE[a.stage]}>{a.stage}</Badge>
      {a.offer?.ctc && <span className="text-claim">{a.offer.ctc} LPA</span>}
      {a.feedback.length > 0 && <span className="text-xs text-claim">Recruiter: {a.feedback[a.feedback.length - 1].text}</span>}
      {options.length > 0 && (
        <span className="ml-auto flex flex-wrap items-center gap-2">
          <Select value={stage} onChange={(e) => setStage(e.target.value)} aria-label="Move to stage">
            <option value="">Move to...</option>
            {options.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </Select>
          {stage === "offered" && <Input className="w-24" type="number" min={1} step="0.1" placeholder="CTC LPA" value={ctc} onChange={(e) => setCtc(e.target.value)} />}
          <Input className="w-40" placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
          <Button disabled={!stage || (stage === "offered" && !Number(ctc)) || advance.isPending} onClick={() => advance.mutate()}>
            Apply
          </Button>
        </span>
      )}
    </li>
  );
}

function PipelineBoard({ drive }: { drive: Drive }) {
  const q = useQuery({ queryKey: ["pipeline", drive._id], queryFn: () => api<Pipeline>(`/drives/${drive._id}/pipeline`) });
  if (q.isLoading) return <Loading />;
  if (!q.data?.applications.length) return <Empty>No applications yet. Eligible students apply from their Drives page.</Empty>;
  const counts = q.data.stages.map((s) => [s, q.data.applications.filter((a) => a.stage === s).length] as const).filter(([, n]) => n > 0);
  return (
    <div className="space-y-2">
      <p className="flex flex-wrap gap-2 text-xs text-claim">
        {counts.map(([s, n]) => (
          <span key={s}>
            {s}: <b>{n}</b>
          </span>
        ))}
      </p>
      <ul>
        {q.data.applications.map((a) => (
          <AppRow key={a.id} a={a} driveId={drive._id} />
        ))}
      </ul>
    </div>
  );
}

export default function OfficerDrives() {
  const qc = useQueryClient();
  const toast = useToast();
  const [company, setCompany] = useState("");
  const [roleTitle, setRoleTitle] = useState("");
  const [date, setDate] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const q = useQuery({ queryKey: ["drives"], queryFn: () => api<{ drives: Drive[] }>("/drives") });
  const create = useMutation({
    mutationFn: () => api("/drives", { body: { company, roleTitle, date } }),
    onSuccess: () => {
      setCompany("");
      setRoleTitle("");
      toast("Drive created", "success");
      qc.invalidateQueries({ queryKey: ["drives"] });
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    create.mutate();
  };

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Create drive</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={submit} className="flex flex-wrap gap-2">
            <Input className="w-48" placeholder="Company" value={company} onChange={(e) => setCompany(e.target.value)} required />
            <Input className="w-48" placeholder="Role title" value={roleTitle} onChange={(e) => setRoleTitle(e.target.value)} required />
            <Input className="w-44" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
            <Button type="submit" disabled={create.isPending}>
              Create
            </Button>
          </form>
          <p className="mt-2 text-xs text-claim">A drive on the same date as an existing one is rejected (409). New drives use the active rule set.</p>
        </CardContent>
      </Card>

      {q.isLoading && <Loading />}
      {q.data?.drives.length === 0 && <Empty>No drives yet. Create the first one above.</Empty>}
      {q.data?.drives.map((d) => (
        <Card key={d._id}>
          <CardHeader className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle>{d.company}</CardTitle>
              <p className="text-sm text-claim">
                {d.roleTitle} on {fmtDate(d.date)}
              </p>
            </div>
            <div className="flex gap-2">
              <Button asChild variant="outline">
                <a href={`${process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api"}/drives/${d._id}/calendar.ics`}>Add to calendar</a>
              </Button>
              <Button variant={open === d._id ? "default" : "outline"} onClick={() => setOpen(open === d._id ? null : d._id)}>
                {open === d._id ? "Hide pipeline" : "View pipeline"}
              </Button>
            </div>
          </CardHeader>
          {open === d._id && (
            <CardContent>
              <PipelineBoard drive={d} />
            </CardContent>
          )}
        </Card>
      ))}
    </>
  );
}
