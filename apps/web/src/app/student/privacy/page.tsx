"use client";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type MySkill } from "@/lib/api";
import { fmtDate } from "@/lib/utils";
import { useToast } from "@/components/providers";
import { Button, Card, CardContent, CardHeader, CardTitle, Empty, Loading, StateBadge } from "@/components/ui/primitives";

interface Consent {
  granted: boolean;
  consentAt: string | null;
  consentRevokedAt: string | null;
}

function Explain({ id }: { id: string }) {
  const [show, setShow] = useState(false);
  const q = useQuery({
    queryKey: ["explain", id],
    queryFn: () => api<{ explanation: string }>(`/skills/${id}/explain`),
    enabled: show,
  });
  return (
    <div className="mt-1 text-sm">
      <Button variant="ghost" className="px-0 text-blue-700 underline" onClick={() => setShow((s) => !s)}>
        Why this state?
      </Button>
      {show && (q.data ? <p className="text-slate-600">{q.data.explanation}</p> : <span className="text-slate-500">Loading...</span>)}
    </div>
  );
}

export default function PrivacyPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const consent = useQuery({ queryKey: ["consent"], queryFn: () => api<Consent>("/consent") });
  const skills = useQuery({ queryKey: ["my-skills"], queryFn: () => api<{ skills: MySkill[] }>("/me/skills") });
  const revoke = useMutation({
    mutationFn: () => api("/consent/revoke", { body: {} }),
    onSuccess: () => {
      qc.invalidateQueries();
      toast("Your data was deleted.", "success");
    },
  });

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Consent</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          {consent.isLoading ? (
            <Loading />
          ) : consent.data?.granted ? (
            <p>You gave consent on {fmtDate(consent.data.consentAt)}.</p>
          ) : (
            <p>
              No active consent.{consent.data?.consentRevokedAt && ` Revoked on ${fmtDate(consent.data.consentRevokedAt)}.`}
            </p>
          )}
          <p className="text-slate-600">
            Revoking deletes all evidence and viva sessions, reverts GitHub-sourced skills to claimed and removes the GitHub token from your session.
          </p>
          <Button variant="destructive" disabled={revoke.isPending} onClick={() => revoke.mutate()}>
            Revoke consent &amp; delete my data
          </Button>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Why each skill has its state</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {skills.data?.skills.length === 0 && <Empty>No skills to explain yet.</Empty>}
          {skills.data?.skills.map((s) => (
            <div key={s.id} className="border-b border-slate-100 pb-2">
              <span className="mr-2 font-medium">{s.label}</span>
              <StateBadge state={s.state} />
              <Explain id={s.id} />
            </div>
          ))}
        </CardContent>
      </Card>
    </>
  );
}
