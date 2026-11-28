"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { API_URL, api, type Me, type MySkill } from "@/lib/api";
import { fmtDate } from "@/lib/utils";
import { useToast } from "@/components/providers";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Dialog,
  DialogClose,
  DialogContent,
  DialogTrigger,
  Empty,
  Loading,
  Select,
  StateBadge,
} from "@/components/ui/primitives";

interface ImportResult {
  repos: Array<{ repo: string; accepted: boolean; message: string; skills: string[] }>;
  skillsLinked: number;
  evidenceRows: number;
}

export default function StudentHome() {
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const [consentChecked, setConsentChecked] = useState(false);
  const [importResult, setImportResult] = useState<ImportResult | null>(null);
  const [claimId, setClaimId] = useState("");

  const me = useQuery({ queryKey: ["me"], queryFn: () => api<Me>("/auth/me") });
  const skills = useQuery({ queryKey: ["my-skills"], queryFn: () => api<{ skills: MySkill[] }>("/me/skills") });
  const catalog = useQuery({
    queryKey: ["catalog"],
    queryFn: () => api<{ skills: Array<{ _id: string; label: string }> }>("/skills/catalog"),
  });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["my-skills"] });
    qc.invalidateQueries({ queryKey: ["me"] });
  };

  const grant = useMutation({ mutationFn: () => api("/consent/grant", { body: {} }), onSuccess: refresh });
  const doImport = useMutation({
    mutationFn: () => api<ImportResult>("/github/import", { body: {} }),
    onSuccess: (r) => {
      setImportResult(r);
      refresh();
    },
  });
  const revoke = useMutation({
    mutationFn: () => api("/consent/revoke", { body: {} }),
    onSuccess: () => {
      setImportResult(null);
      setConsentChecked(false);
      refresh();
      toast("Evidence and viva data deleted. GitHub-sourced skills reverted to claimed.", "success");
    },
  });
  const claim = useMutation({
    mutationFn: () => api("/me/skills", { body: { skillId: claimId } }),
    onSuccess: () => {
      setClaimId("");
      refresh();
    },
  });
  const startViva = useMutation({
    mutationFn: (studentSkillId: string) => api<{ viva: { _id: string } }>("/viva/start", { body: { studentSkillId } }),
    onSuccess: (r) => router.push(`/student/viva/${r.viva._id}`),
  });

  const user = me.data?.user;
  const consented = Boolean(user?.consentAt && !user.consentRevokedAt);

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Connect GitHub</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <p className="text-slate-600">
            Praman reads only your public repos, and only commits authored by you count as evidence.
          </p>
          {!consented ? (
            <label className="flex items-start gap-2">
              <input type="checkbox" checked={consentChecked} onChange={(e) => setConsentChecked(e.target.checked)} className="mt-1" />
              <span>I consent to Praman reading my public GitHub repositories to link skill evidence.</span>
            </label>
          ) : (
            <p>Consent given on {fmtDate(user?.consentAt)}.</p>
          )}
          <div className="flex flex-wrap gap-2">
            {!consented && (
              <Button disabled={!consentChecked || grant.isPending} onClick={() => grant.mutate()}>
                Give consent
              </Button>
            )}
            {consented && !user?.githubConnected && (
              <Button asChild>
                <a href={`${API_URL}/auth/github`}>Reconnect GitHub</a>
              </Button>
            )}
            {consented && user?.githubConnected && (
              <Button disabled={doImport.isPending} onClick={() => doImport.mutate()}>
                {doImport.isPending ? "Importing..." : "Import my repos"}
              </Button>
            )}
            <Button asChild variant="outline">
              <a href={`${API_URL}/resume`}>Download resume (PDF)</a>
            </Button>
            <Dialog>
              <DialogTrigger asChild>
                <Button variant="destructive">Revoke &amp; delete</Button>
              </DialogTrigger>
              <DialogContent title="Revoke consent and delete data?">
                <p className="mb-4 text-sm">
                  This deletes all evidence and viva sessions and reverts GitHub-sourced skills to claimed. This cannot be undone.
                </p>
                <div className="flex justify-end gap-2">
                  <DialogClose asChild>
                    <Button variant="outline">Cancel</Button>
                  </DialogClose>
                  <DialogClose asChild>
                    <Button variant="destructive" onClick={() => revoke.mutate()}>
                      Revoke &amp; delete
                    </Button>
                  </DialogClose>
                </div>
              </DialogContent>
            </Dialog>
          </div>
          {importResult && (
            <div className="space-y-1 rounded border border-slate-200 p-3">
              <p className="font-medium">
                {importResult.skillsLinked} skill(s) linked, {importResult.evidenceRows} evidence file(s).
              </p>
              {importResult.repos.map((r) => (
                <p key={r.repo} className={r.accepted ? "text-green-700" : "text-red-700"}>
                  <a href={r.repo} target="_blank" rel="noreferrer" className="underline">
                    {r.repo.replace("https://github.com/", "")}
                  </a>{" "}
                  — {r.message}
                  {r.skills.length > 0 && ` Skills: ${r.skills.join(", ")}`}
                </p>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex items-center justify-between">
          <CardTitle>My skills</CardTitle>
          <div className="flex gap-2">
            <Select value={claimId} onChange={(e) => setClaimId(e.target.value)}>
              <option value="">Claim a skill...</option>
              {catalog.data?.skills.map((s) => (
                <option key={s._id} value={s._id}>
                  {s.label}
                </option>
              ))}
            </Select>
            <Button disabled={!claimId || claim.isPending} onClick={() => claim.mutate()}>
              Claim
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {skills.isLoading && <Loading />}
          {skills.data?.skills.length === 0 && <Empty>No skills yet. Claim one or import your GitHub repos.</Empty>}
          {skills.data?.skills.map((s) => (
            <div key={s.id} className="rounded border border-slate-200 p-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{s.label}</span>
                <StateBadge state={s.state} />
                {s.state === "verified" && <Badge>expires {fmtDate(s.expiresAt)}</Badge>}
                {s.state === "evidence_linked" && (
                  <Button className="ml-auto" disabled={startViva.isPending} onClick={() => startViva.mutate(s.id)}>
                    Defend your repo
                  </Button>
                )}
              </div>
              {s.evidence.length > 0 && (
                <ul className="mt-2 space-y-0.5 text-xs text-slate-600">
                  {s.evidence.map((e) => (
                    <li key={e.id}>
                      <a className="underline" href={e.fileUrl} target="_blank" rel="noreferrer">
                        {e.filePath}
                      </a>{" "}
                      @{" "}
                      <a className="font-mono underline" href={e.commitUrl} target="_blank" rel="noreferrer">
                        {e.commitSha.slice(0, 7)}
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </CardContent>
      </Card>
    </>
  );
}
