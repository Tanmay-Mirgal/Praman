"use client";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { useToast } from "@/components/providers";
import { ApprovalsPanel } from "@/components/ApprovalsPanel";
import { Button, Card, CardContent, CardHeader, CardTitle, Select, Textarea } from "@/components/ui/primitives";

export default function MentorPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const [userId, setUserId] = useState("");
  const [skillId, setSkillId] = useState("");
  const [note, setNote] = useState("");
  const students = useQuery({
    queryKey: ["mentor-students"],
    queryFn: () => api<{ students: Array<{ _id: string; name: string; branch?: string }> }>("/attestations/students"),
  });
  const catalog = useQuery({
    queryKey: ["catalog"],
    queryFn: () => api<{ skills: Array<{ _id: string; label: string }> }>("/skills/catalog"),
  });
  const support = useQuery({
    queryKey: ["support-students"],
    queryFn: () => api<{ students: Array<{ _id: string; name: string; branch?: string; cgpa?: number; backlogs?: number }> }>("/mentor/support-students"),
  });
  const attest = useMutation({
    mutationFn: () => api("/attestations", { body: { userId, skillId, note } }),
    onSuccess: () => {
      setNote("");
      toast("Attestation sent for approval. A different reviewer must approve it.", "success");
      qc.invalidateQueries({ queryKey: ["approvals"] });
    },
  });

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Attest a skill (non-repo route)</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          <div className="flex flex-wrap gap-2">
            <Select value={userId} onChange={(e) => setUserId(e.target.value)}>
              <option value="">Student...</option>
              {students.data?.students.map((s) => (
                <option key={s._id} value={s._id}>
                  {s.name} {s.branch ? `(${s.branch})` : ""}
                </option>
              ))}
            </Select>
            <Select value={skillId} onChange={(e) => setSkillId(e.target.value)}>
              <option value="">Skill...</option>
              {catalog.data?.skills.map((s) => (
                <option key={s._id} value={s._id}>
                  {s.label}
                </option>
              ))}
            </Select>
          </div>
          <Textarea rows={3} placeholder="Note (required): what did you observe?" value={note} onChange={(e) => setNote(e.target.value)} />
          <Button disabled={!userId || !skillId || note.trim().length < 3 || attest.isPending} onClick={() => attest.mutate()}>
            Submit attestation
          </Button>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Students assigned to you for support</CardTitle>
        </CardHeader>
        <CardContent className="text-sm">
          {support.data && support.data.students.length === 0 && <p className="text-claim">No students assigned yet. Your officer assigns students after confirming a review.</p>}
          <ul className="space-y-1">
            {support.data?.students.map((s) => (
              <li key={s._id}>
                <b>{s.name}</b> {s.branch ? `(${s.branch})` : ""} CGPA {s.cgpa ?? "n/a"}, {s.backlogs ?? 0} backlogs
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
      <ApprovalsPanel />
    </>
  );
}
