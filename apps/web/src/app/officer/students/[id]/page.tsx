"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { API_URL, api, type ProfileView } from "@/lib/api";
import { useToast } from "@/components/providers";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/shared/EmptyState";
import { Input } from "@/components/ui/input";
import { Loading } from "@/components/shared/Loader";
import { PageHeader } from "@/components/shared/PageHeader";
import { StatusBadge } from "@/components/shared/StatusBadge";

type View = ProfileView & { roadmap: { done: number; total: number; targetRole: string } | null };

export default function StudentDetail() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ["officer-student", id], queryFn: () => api<View>(`/officer/students/${id}`) });
  const [cgpa, setCgpa] = useState("");
  const [backlogs, setBacklogs] = useState("");
  const d = q.data;
  useEffect(() => {
    if (!d) return;
    setCgpa(String(d.user.academics.confirmed?.cgpa ?? d.user.academics.entered.cgpa ?? ""));
    setBacklogs(String(d.user.academics.confirmed?.backlogs ?? d.user.academics.entered.backlogs ?? ""));
  }, [d]);
  const refresh = () => qc.invalidateQueries({ queryKey: ["officer-student", id] });
  const confirmAcademics = useMutation({
    mutationFn: () => api(`/officer/students/${id}/academics`, { method: "PATCH", body: { cgpa: Number(cgpa), backlogs: Number(backlogs) } }),
    onSuccess: () => {
      toast("Academic record confirmed", "success");
      refresh();
    },
  });
  const confirmSkill = useMutation({ mutationFn: (skill: string) => api(`/officer/students/${id}/skills/confirm`, { body: { skill, note: "Evidence reviewed" } }), onSuccess: refresh });
  const unconfirm = useMutation({ mutationFn: (skill: string) => api(`/officer/students/${id}/skills/confirm`, { method: "DELETE", body: { skill } }), onSuccess: refresh });

  if (!d) return <Loading />;
  return (
    <>
      <PageHeader title={d.user.name} hint={`${d.user.branch ?? ""} · class of ${d.user.gradYear ?? "?"} · target role ${d.user.targetRole ?? "not set"}`}>
        <Button asChild variant="outline">
          <Link href="/officer/students">All students</Link>
        </Button>
      </PageHeader>

      <Card>
        <CardHeader>
          <CardTitle>Academic record</CardTitle>
          <p className="text-sm text-claim">
            Student entered: CGPA {d.user.academics.entered.cgpa ?? "none"}, backlogs {d.user.academics.entered.backlogs ?? "none"}.{" "}
            {d.user.academics.confirmed ? <Badge variant="verified">Confirmed by an officer</Badge> : <Badge variant="attention">Not confirmed</Badge>}
          </p>
        </CardHeader>
        <CardContent className="flex flex-wrap items-end gap-2 text-sm">
          <label>
            <span className="block text-xs text-claim">Confirmed CGPA</span>
            <Input className="w-28" type="number" step="0.01" min={0} max={10} value={cgpa} onChange={(e) => setCgpa(e.target.value)} />
          </label>
          <label>
            <span className="block text-xs text-claim">Active backlogs</span>
            <Input className="w-28" type="number" min={0} value={backlogs} onChange={(e) => setBacklogs(e.target.value)} />
          </label>
          <Button disabled={cgpa === "" || backlogs === "" || confirmAcademics.isPending} onClick={() => confirmAcademics.mutate()}>
            Confirm record
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Skills</CardTitle>
          <p className="text-sm text-claim">Confirming a skill after reviewing the student's evidence marks it Verified.</p>
        </CardHeader>
        <CardContent>
          {d.skills.length === 0 ? (
            <EmptyState compact title="No skills listed." />
          ) : (
            <ul className="space-y-2 text-sm">
              {d.skills.map((s) => (
                <li key={s.name} className="rounded-lg border border-line bg-white p-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="flex items-center gap-2">
                      <b>{s.name}</b> <StatusBadge status={s.status} />
                    </span>
                    {s.support.some((x) => x.type === "officer") ? (
                      <Button variant="ghost" onClick={() => unconfirm.mutate(s.name)}>
                        Remove confirmation
                      </Button>
                    ) : (
                      <Button
                        variant="outline"
                        disabled={confirmSkill.isPending || s.support.length === 0}
                        title={s.support.length === 0 ? "No evidence to review yet. A skill cannot be verified without proof." : undefined}
                        onClick={() => confirmSkill.mutate(s.name)}
                      >
                        Confirm as verified
                      </Button>
                    )}
                  </div>
                  <details className="mt-1 text-xs text-claim">
                    <summary className="cursor-pointer">{s.support.length === 0 ? "No evidence on the profile" : `Evidence (${s.support.length})`}</summary>
                    <ul className="mt-1 list-disc pl-5">
                      {s.support.map((x, i) => (
                        <li key={i}>
                          <Badge>{x.type}</Badge> {x.label}
                        </li>
                      ))}
                    </ul>
                  </details>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Projects, achievements and resume</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          {d.projects.map((p) => (
            <p key={p.id}>
              <b>{p.title}</b> {p.repo && <a className="underline" href={p.repo.url} target="_blank" rel="noreferrer">{p.repo.fullName}</a>}
              <span className="block text-claim">{p.contribution || p.description}</span>
            </p>
          ))}
          {d.projects.length === 0 && <EmptyState compact title="No projects." />}
          {d.achievements.map((a) => (
            <p key={a.id}>
              <b>{a.title}</b> <Badge>{a.kind}</Badge> <span className="text-claim">{a.organization}</span>
            </p>
          ))}
          {d.resume ? (
            <Button asChild variant="outline">
              <a href={`${API_URL}/officer/students/${id}/resume`} target="_blank" rel="noreferrer">
                Open resume ({d.resume.filename})
              </a>
            </Button>
          ) : (
            <p className="text-claim">No resume uploaded.</p>
          )}
          <p className="text-claim">{d.roadmap ? `Roadmap: ${d.roadmap.done} of ${d.roadmap.total} tasks done.` : "No roadmap yet."}</p>
        </CardContent>
      </Card>
    </>
  );
}
