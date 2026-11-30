"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api } from "@/lib/api";
import { type Meta, type MockConfig, type SessionView } from "@/features/mock-interview/schemas/types";
import { errorText } from "@/features/mock-interview/format";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent } from "@/components/ui/dialog";
import { Select } from "@/components/ui/input";
import { useToast } from "@/components/providers";
import { Skeleton } from "./bits";

interface Recommendation {
  config: MockConfig;
  reasons: string[];
  label: string;
}

const LABELS: Record<string, string> = { beginner: "Beginner", intermediate: "Intermediate", advanced: "Advanced" };

export function NewInterviewDialog({ open, onOpenChange, meta, hasActive }: { open: boolean; onOpenChange: (o: boolean) => void; meta: Meta | undefined; hasActive: boolean }) {
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const rec = useQuery({ queryKey: ["aimock", "recommendation"], queryFn: () => api<Recommendation>("/aimock/recommendation"), enabled: open, staleTime: 60_000 });
  const [cfg, setCfg] = useState<MockConfig | null>(null);
  const [confirmAbandon, setConfirmAbandon] = useState(false);

  useEffect(() => {
    if (rec.data && !cfg) setCfg(rec.data.config);
  }, [rec.data, cfg]);
  useEffect(() => {
    if (!open) {
      setConfirmAbandon(false);
      setCfg(null);
    }
  }, [open]);

  const create = useMutation({
    mutationFn: (abandonExisting: boolean) => api<{ session: SessionView }>("/aimock/sessions", { body: { config: cfg, abandonExisting } }),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ["aimock"] });
      onOpenChange(false);
      router.push(`/student/practice/${r.session.id}`);
    },
    onError: (e) => {
      if (e instanceof ApiError && e.code === "active_session_exists") setConfirmAbandon(true);
      else toast(errorText(e));
    },
  });

  const set = <K extends keyof MockConfig>(k: K, v: MockConfig[K]) => setCfg((c) => (c ? { ...c, [k]: v } : c));
  const len = cfg && meta ? meta.lengths[cfg.length] : null;
  const persona = cfg && meta ? meta.personas.find((p) => p.id === cfg.persona) : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Start a new mock interview">
        {!meta || !cfg ? (
          <div className="space-y-3" aria-busy>
            <Skeleton className="h-10" />
            <Skeleton className="h-10" />
            <Skeleton className="h-10" />
          </div>
        ) : (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              create.mutate(false);
            }}
          >
            {rec.data && (
              <div className="rounded-lg border border-progress/25 bg-progress-soft p-3 text-xs text-foreground/80">
                <p className="font-medium text-progress">Suggested for you</p>
                <ul className="mt-1 list-disc space-y-0.5 pl-4">{rec.data.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
                <p className="mt-1 text-muted-foreground">{rec.data.label}</p>
              </div>
            )}
            <Field label="Target job role">
              <Select className="w-full" value={cfg.role} onChange={(e) => set("role", e.target.value)}>
                {meta.roles.map((r) => <option key={r}>{r}</option>)}
              </Select>
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Difficulty">
                <Select className="w-full" value={cfg.difficulty} onChange={(e) => set("difficulty", e.target.value as MockConfig["difficulty"])}>
                  {meta.difficulties.map((d) => <option key={d} value={d}>{LABELS[d]}</option>)}
                </Select>
              </Field>
              <Field label="Programming language">
                <Select className="w-full" value={cfg.language} onChange={(e) => set("language", e.target.value)}>
                  {meta.languages.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
                </Select>
              </Field>
            </div>
            <Field label="Interviewer">
              <div className="mb-2 inline-flex rounded-lg border border-border bg-muted/50 p-0.5" role="group" aria-label="Interviewer voice and look">
                {(["male", "female"] as const).map((g) => (
                  <button
                    key={g}
                    type="button"
                    aria-pressed={persona?.gender === g}
                    onClick={() => {
                      if (persona?.gender === g) return;
                      const next = meta.personas.find((p) => p.gender === g && p.title === persona?.title) ?? meta.personas.find((p) => p.gender === g);
                      if (next) set("persona", next.id);
                    }}
                    className={`rounded-md px-3 py-1 text-xs font-medium capitalize transition-colors ${persona?.gender === g ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
                  >
                    {g}
                  </button>
                ))}
              </div>
              <Select className="w-full" value={cfg.persona} onChange={(e) => set("persona", e.target.value)}>
                {meta.personas.filter((p) => !persona || p.gender === persona.gender).map((p) => <option key={p.id} value={p.id}>{p.name}, {p.title}</option>)}
              </Select>
              {persona && <p className="mt-1 text-xs text-muted-foreground">{persona.interviewType}. A synthetic interviewer, not a real person.</p>}
            </Field>
            <Field label="Interview round length">
              <Select className="w-full" value={String(cfg.interviewMinutes ?? "")} onChange={(e) => setCfg((c) => (c ? { ...c, interviewMinutes: e.target.value ? (Number(e.target.value) as MockConfig["interviewMinutes"]) : undefined } : c))}>
                <option value="">Use the length preset{len ? ` (${len.interviewMinutes} min)` : ""}</option>
                {[15, 20, 25, 30].map((m) => <option key={m} value={m}>{m} minutes</option>)}
              </Select>
              <p className="mt-1 text-xs text-muted-foreground">How long the live interview runs. You get a two-minute warning before it wraps up.</p>
            </Field>
            <Field label="Length">
              <Select className="w-full" value={cfg.length} onChange={(e) => set("length", e.target.value as MockConfig["length"])}>
                {(Object.keys(meta.lengths) as Array<keyof Meta["lengths"]>).map((k) => (
                  <option key={k} value={k}>{meta.lengths[k].label}: about {meta.lengths[k].aptitudeMinutes + meta.lengths[k].codingMinutes + meta.lengths[k].interviewMinutes} minutes</option>
                ))}
              </Select>
              {len && (
                <p className="mt-1 text-xs text-muted-foreground">
                  Round 1: {len.aptitudeQuestions} questions, {len.aptitudeMinutes} min. Round 2: {len.codingChallenges} coding {len.codingChallenges === 1 ? "challenge" : "challenges"}, {len.codingMinutes} min. Round 3: {len.interviewMinutes} min conversation.
                </p>
              )}
            </Field>

            {hasActive && !confirmAbandon && <p className="text-xs text-attention">You have an interview in progress. Starting a new one asks you to abandon it first.</p>}
            {confirmAbandon && (
              <div className="rounded-lg border border-attention/30 bg-attention-soft p-3 text-sm" role="alert">
                <p className="font-medium">Abandon your current attempt?</p>
                <p className="mt-0.5 text-foreground/80">Your unfinished interview will be closed and cannot be reopened. Finished attempts and their reports are kept.</p>
                <div className="mt-2 flex gap-2">
                  <Button type="button" variant="destructive" disabled={create.isPending} onClick={() => create.mutate(true)}>Abandon and start new</Button>
                  <Button type="button" variant="outline" onClick={() => setConfirmAbandon(false)}>Keep current</Button>
                </div>
              </div>
            )}
            <div className="flex justify-end gap-2 pt-1">
              <DialogClose render={<Button type="button" variant="outline" />}>Cancel</DialogClose>
              <Button type="submit" disabled={create.isPending || confirmAbandon}>{create.isPending ? "Creating..." : "Create interview"}</Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block font-medium">{label}</span>
      {children}
    </label>
  );
}
