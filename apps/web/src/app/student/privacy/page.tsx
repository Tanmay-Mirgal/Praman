"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { API_URL, api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Loading } from "@/components/shared/Loader";
import { PageHeader } from "@/components/shared/PageHeader";
import { useToast } from "@/components/providers";

interface Purpose {
  id: string;
  label: string;
  basis: string;
  required: boolean;
}

export default function PrivacyPage() {
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const [confirm, setConfirm] = useState("");
  const purposes = useQuery({ queryKey: ["purposes"], queryFn: () => api<{ purposes: Purpose[] }>("/me/purposes") });
  const mockShare = useQuery({ queryKey: ["mock-share"], queryFn: () => api<{ share: boolean }>("/me/mock-share") });
  const setMockShare = useMutation({
    mutationFn: (share: boolean) => api<{ share: boolean }>("/me/mock-share", { method: "PUT", body: { share } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["mock-share"] }),
  });
  const consent = useQuery({ queryKey: ["consent"], queryFn: () => api<{ granted: boolean }>("/consent") });
  const revoke = useMutation({
    mutationFn: () => api<{ reposRemoved: number }>("/consent/revoke", { body: {} }),
    onSuccess: (r) => {
      toast(`GitHub access removed. ${r.reposRemoved} repository analysis item(s) deleted.`, "success");
      qc.invalidateQueries();
    },
  });
  const erase = useMutation({
    mutationFn: () => api("/me/erase", { body: { confirm: "ERASE" } }),
    onSuccess: () => {
      qc.clear();
      router.replace("/login");
    },
  });

  return (
    <>
      <PageHeader title="Privacy and my data" hint="What Praman uses, why, and how to export or delete it." />
      <Card>
        <CardHeader>
          <CardTitle>How your data is used</CardTitle>
        </CardHeader>
        <CardContent>
          {!purposes.data ? (
            <Loading />
          ) : (
            <ul className="space-y-2 text-sm">
              {purposes.data.purposes.map((p) => (
                <li key={p.id}>
                  <b>{p.label}.</b> <span className="text-claim">Basis: {p.basis}.</span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Mock interview summary</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          <p className="text-muted-foreground">Placement officers can see a summary of your latest mock interview (overall score and round scores) when they review your application. Off unless you switch it on. It never decides eligibility.</p>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={Boolean(mockShare.data?.share)} disabled={!mockShare.data || setMockShare.isPending} onChange={(e) => setMockShare.mutate(e.target.checked)} />
            Share my mock interview summary with my college&apos;s placement officers
          </label>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>GitHub access</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          <p>{consent.data?.granted ? "You allowed Praman to read repositories you select." : "You have not allowed GitHub access."}</p>
          {consent.data?.granted && (
            <Button variant="outline" disabled={revoke.isPending} onClick={() => revoke.mutate()}>
              Revoke access and delete repository analysis
            </Button>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Export or erase</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <Button asChild variant="outline">
            <a href={`${API_URL}/me/export`}>Download all my data (JSON)</a>
          </Button>
          <div className="rounded-lg border border-alarm/30 bg-alarm-soft p-3">
            <p className="font-medium text-alarm">Erase my account data</p>
            <p className="mt-1 text-claim">Deletes your profile, resume, roadmap, practice attempts and applications. Past eligibility decisions stay as anonymous records. This cannot be undone.</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Input className="w-48" placeholder='Type "ERASE"' value={confirm} onChange={(e) => setConfirm(e.target.value)} aria-label="Type ERASE to confirm" />
              <Button variant="destructive" disabled={confirm !== "ERASE" || erase.isPending} onClick={() => erase.mutate()}>
                Erase everything
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>
    </>
  );
}
