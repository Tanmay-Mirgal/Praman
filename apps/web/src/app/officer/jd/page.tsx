"use client";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { fmtDate } from "@/lib/utils";
import { useToast } from "@/components/providers";
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Empty, Input, Loading, Textarea } from "@/components/ui/primitives";

interface Jd {
  _id: string;
  title: string;
  status: "pending" | "approved" | "rejected";
  skills: string[];
  createdAt: string;
}

export default function JdPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const list = useQuery({ queryKey: ["jds"], queryFn: () => api<{ jds: Jd[] }>("/jd") });
  const submit = useMutation({
    mutationFn: () => api<{ skills: string[] }>("/jd", { body: { title, text } }),
    onSuccess: (r) => {
      toast(`Extracted ${r.skills.length} skill(s). Approve them in the Approvals queue.`, "success");
      setTitle("");
      setText("");
      qc.invalidateQueries({ queryKey: ["jds"] });
      qc.invalidateQueries({ queryKey: ["approvals"] });
    },
  });

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Paste a job description</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          <Input placeholder="Title" value={title} onChange={(e) => setTitle(e.target.value)} />
          <Textarea rows={8} placeholder="Paste the JD text (min 20 characters)" value={text} onChange={(e) => setText(e.target.value)} />
          <Button disabled={!title.trim() || text.trim().length < 20 || submit.isPending} onClick={() => submit.mutate()}>
            {submit.isPending ? "Extracting..." : "Extract skills"}
          </Button>
          <p className="text-xs text-slate-500">AI maps the JD to the seeded skill catalog; unknown labels are dropped. Extraction is saved only after you approve it.</p>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Job descriptions</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          {list.isLoading && <Loading />}
          {list.data?.jds.length === 0 && <Empty>No JDs yet.</Empty>}
          {list.data?.jds.map((j) => (
            <div key={j._id} className="flex flex-wrap items-center gap-2 border-b border-slate-100 pb-2">
              <b>{j.title}</b>
              <Badge tone={j.status === "approved" ? "green" : j.status === "pending" ? "orange" : "red"}>{j.status}</Badge>
              <span className="text-slate-500">{fmtDate(j.createdAt)}</span>
              <span className="text-slate-600">{j.skills.join(", ") || "no skills"}</span>
            </div>
          ))}
        </CardContent>
      </Card>
    </>
  );
}
