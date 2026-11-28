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
  Journey,
  Ladder,
  Loading,
  Select,
  StateBadge,
} from "@/components/ui/primitives";

interface ImportResult {
  repos: Array<{ repo: string; accepted: boolean; message: string; skills: string[] }>;
  skillsLinked: number;
  evidenceRows: number;
}

const STATE_ORDER = { verified: 0, evidence_linked: 1, observed: 2, expired: 3, claimed: 4 } as const;

/** Confidence is a 0-1 reading of how strong the evidence is. Flags are prompts for a closer look, never accusations. */
function Proof({ s }: { s: MySkill }) {
  const qc = useQueryClient();
  const toast = useToast();
  const creds = useQuery({ queryKey: ["credentials"], queryFn: () => api<{ credentials: Array<{ publicId: string; studentSkillId: string }> }>("/me/credentials") });
  const mine = creds.data?.credentials.find((c) => c.studentSkillId === s.id);
  const make = useMutation({
    mutationFn: () => api<{ publicId: string }>("/me/credentials", { body: { studentSkillId: s.id } }),
    onSuccess: () => {
      toast("Public proof created. Anyone with the link can verify this skill.", "success");
      qc.invalidateQueries({ queryKey: ["credentials"] });
    },
  });
  const revoke = useMutation({
    mutationFn: () => api(`/me/credentials/${mine!.publicId}`, { method: "DELETE" }),
    onSuccess: () => {
      toast("Public proof withdrawn.", "success");
      qc.invalidateQueries({ queryKey: ["credentials"] });
    },
  });
  if (s.state !== "verified") return null;
  return mine ? (
    <span className="flex flex-wrap items-center gap-2 text-xs">
      <a className="underline" href={`/verify/${mine.publicId}`} target="_blank" rel="noreferrer">
        Public proof link
      </a>
      <Button variant="ghost" disabled={revoke.isPending} onClick={() => revoke.mutate()}>
        Withdraw
      </Button>
    </span>
  ) : (
    <Button variant="outline" disabled={make.isPending} onClick={() => make.mutate()}>
      Create public proof
    </Button>
  );
}

function Confidence({ s }: { s: MySkill }) {
  if (s.confidence == null) return null;
  const pct = Math.round(s.confidence * 100);
  return (
    <details className="text-xs text-claim">
      <summary className="cursor-pointer select-none">
        Evidence confidence {pct}%
        {s.coherenceFlags && s.coherenceFlags.length > 0 && <span className="ml-2 text-lapse">needs a closer look</span>}
      </summary>
      <div className="mt-1 space-y-1">
        <div className="h-1.5 w-40 rounded bg-line">
          <div className="h-1.5 rounded bg-evid" style={{ width: `${pct}%` }} />
        </div>
        <ul className="space-y-0.5">
          {s.confidenceFactors?.map((f) => (
            <li key={f.key}>
              {f.label}: {Math.round(f.value * 100)}% <span className="text-claim/70">({f.note})</span>
            </li>
          ))}
        </ul>
        {s.coherenceFlags?.map((f) => (
          <p key={f.code} className="text-lapse">
            {f.label}. {f.detail}
          </p>
        ))}
        <p>This number never blocks verification. It tells reviewers how much evidence stands behind the skill.</p>
      </div>
    </details>
  );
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
      toast(`Import finished: ${r.skillsLinked} skill(s) linked from ${r.repos.filter((x) => x.accepted).length} repo(s).`, "success");
    },
  });
  const revoke = useMutation({
    mutationFn: () => api("/consent/revoke", { body: {} }),
    onSuccess: () => {
      setImportResult(null);
      setConsentChecked(false);
      refresh();
      toast("Deleted your evidence and viva data. GitHub-sourced skills are back to claimed.", "success");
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
  const list = [...(skills.data?.skills ?? [])].sort((a, b) => STATE_ORDER[a.state] - STATE_ORDER[b.state] || a.label.localeCompare(b.label));
  const hasEvidence = list.some((s) => s.evidence.length > 0);
  const hasVerified = list.some((s) => s.state === "verified");

  return (
    <>
      <Journey
        steps={[
          { title: "Give consent", hint: "Allow Praman to read your public repos.", done: consented },
          { title: "Import your repos", hint: "Skills are linked to commits you authored.", done: hasEvidence },
          { title: "Defend and get verified", hint: "Answer 5 questions about your code.", done: hasVerified },
        ]}
      />

      <Card>
        <CardHeader>
          <CardTitle>GitHub evidence</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <p className="text-claim">Only public repositories are read, and only commits authored by you count. Forks you never committed to are rejected.</p>
          {!consented ? (
            <label className="flex items-start gap-2">
              <input type="checkbox" checked={consentChecked} onChange={(e) => setConsentChecked(e.target.checked)} className="mt-1 h-4 w-4" />
              <span>I consent to Praman reading my public GitHub repositories to link skill evidence.</span>
            </label>
          ) : (
            <p>
              Consent given on <b>{fmtDate(user?.consentAt)}</b>.
              {user?.githubLogin && <> Signed in as <b>@{user.githubLogin}</b>.</>}
            </p>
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
                {doImport.isPending ? "Reading your repos..." : "Import my repos"}
              </Button>
            )}
            <Button asChild variant="outline">
              <a href={`${API_URL}/resume`}>Download resume PDF</a>
            </Button>
            <Dialog>
              <DialogTrigger asChild>
                <Button variant="ghost" className="text-alarm hover:bg-alarm-soft">
                  Revoke and delete my data
                </Button>
              </DialogTrigger>
              <DialogContent title="Revoke consent and delete your data?">
                <p className="mb-4 text-sm text-claim">
                  This deletes all evidence and viva sessions and sets GitHub-sourced skills back to claimed. It cannot be undone.
                </p>
                <div className="flex justify-end gap-2">
                  <DialogClose asChild>
                    <Button variant="outline">Keep my data</Button>
                  </DialogClose>
                  <DialogClose asChild>
                    <Button variant="destructive" onClick={() => revoke.mutate()}>
                      Revoke and delete
                    </Button>
                  </DialogClose>
                </div>
              </DialogContent>
            </Dialog>
          </div>

          {importResult && (
            <div className="space-y-2 rounded-lg border border-line bg-paper p-3">
              <p className="font-medium">
                {importResult.skillsLinked} skill(s) linked from {importResult.evidenceRows} evidence file(s).
              </p>
              <ul className="space-y-1.5">
                {importResult.repos.map((r) => (
                  <li key={r.repo} className="flex flex-wrap items-baseline gap-x-2">
                    <Badge tone={r.accepted ? "green" : "orange"}>{r.accepted ? "Accepted" : "Skipped"}</Badge>
                    <a href={r.repo} target="_blank" rel="noreferrer" className="font-medium underline decoration-line underline-offset-2">
                      {r.repo.replace("https://github.com/", "")}
                    </a>
                    <span className="text-claim">{r.message.replace(/^(Accepted|Rejected|Skipped): /, "")}</span>
                    {r.skills.length > 0 && <span className="w-full pl-0 text-claim">Skills found: {r.skills.join(", ")}</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle>Skills on your ladder</CardTitle>
          <div className="flex gap-2">
            <Select value={claimId} onChange={(e) => setClaimId(e.target.value)} aria-label="Skill to claim">
              <option value="">Claim a skill...</option>
              {catalog.data?.skills.map((s) => (
                <option key={s._id} value={s._id}>
                  {s.label}
                </option>
              ))}
            </Select>
            <Button variant="outline" disabled={!claimId || claim.isPending} onClick={() => claim.mutate()}>
              Claim
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {skills.isLoading && <Loading />}
          {skills.data && list.length === 0 && <Empty>No skills yet. Import your GitHub repos above, or claim a skill to start its ladder.</Empty>}
          <ul className="divide-y divide-line">
            {list.map((s) => (
              <li key={s.id} className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-base font-semibold">{s.label}</span>
                    <StateBadge state={s.state} />
                    {s.state === "verified" && <span className="text-xs text-claim">valid until {fmtDate(s.expiresAt)}</span>}
                  </div>
                  {s.state === "observed" && (
                    <p className="text-xs text-claim">GitHub shows this language in your repos, but no file with your own commits proves it yet. Commit some {s.label} of your own and re-import.</p>
                  )}
                  <Confidence s={s} />
                  {s.evidence.length > 0 && (
                    <ul className="space-y-0.5 text-xs text-claim">
                      {s.evidence.map((e) => (
                        <li key={e.id} className="truncate">
                          <a className="underline decoration-line underline-offset-2" href={e.fileUrl} target="_blank" rel="noreferrer">
                            {e.filePath}
                          </a>{" "}
                          in{" "}
                          <a className="font-mono underline decoration-line underline-offset-2" href={e.commitUrl} target="_blank" rel="noreferrer">
                            {e.commitSha.slice(0, 7)}
                          </a>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div className="flex shrink-0 flex-col items-start gap-2 sm:items-end">
                  <Ladder state={s.state} />
                  <Proof s={s} />
                  {s.state === "evidence_linked" && (
                    <Button disabled={startViva.isPending} onClick={() => startViva.mutate(s.id)}>
                      Defend your repo
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </>
  );
}
