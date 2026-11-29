"use client";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type Milestone, type RoadmapView } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Loader } from "@/components/shared/Loader";
import { MilestoneProof } from "@/features/roadmap/components/MilestoneProof";

export const useRoadmap = () =>
  useQuery({
    queryKey: ["roadmap"],
    queryFn: () => api<{ roadmap: RoadmapView | null }>("/me/roadmap"),
    // The resources agent finishes after the roadmap is saved; poll until it is done.
    refetchInterval: (q) => (q.state.data?.roadmap?.resourcesStatus === "pending" ? 3000 : false),
  });

const EVIDENCE: Record<Milestone["evidenceState"], { text: string; tone: "unverified" | "attention" | "progress" }> = {
  no_evidence_yet: { text: "No evidence yet", tone: "unverified" },
  self_declared: { text: "Unverified", tone: "attention" },
  has_evidence: { text: "In Progress (evidence on profile)", tone: "progress" },
};

const KIND_LABEL: Record<Milestone["resources"][number]["kind"], string> = {
  docs: "Docs",
  roadmap: "Roadmap",
  course: "Course",
  video: "Video",
  practice: "Practice",
  article: "Article",
};

function useToggles() {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: ["roadmap"] });
  const step = useMutation({
    mutationFn: (v: { id: string; done: boolean }) => api(`/me/roadmap/milestones/${v.id}`, { method: "PATCH", body: { done: v.done } }),
    onSuccess: refresh,
  });
  const topic = useMutation({
    mutationFn: (v: { id: string; key: string; done: boolean }) => api(`/me/roadmap/milestones/${v.id}/topics/${v.key}`, { method: "PATCH", body: { done: v.done } }),
    onSuccess: refresh,
  });
  return { step, topic };
}

function Topics({ m, side, onToggle }: { m: Milestone; side: "left" | "right" | "below"; onToggle: (key: string, done: boolean) => void }) {
  if (!m.topics.length) return null;
  return (
    <ul className={`flex flex-col gap-1.5 ${side === "left" ? "items-end" : "items-start"}`} aria-label={`Topics for ${m.skill}`}>
      {m.topics.map((t) => (
        <li key={t.key} className="flex items-center gap-1.5">
          {side === "left" && <span aria-hidden className="hidden h-px w-5 border-t border-dashed border-ink/30 md:block" />}
          <button
            type="button"
            onClick={() => onToggle(t.key, !t.done)}
            aria-pressed={t.done}
            className={`max-w-[15rem] rounded-lg border px-2.5 py-1 text-left text-xs leading-snug transition ${t.done ? "border-evid/30 bg-evid-soft text-evid" : "border-line bg-white hover:border-ink/40"}`}
          >
            <span aria-hidden className="mr-1">{t.done ? "✓" : "○"}</span>
            <span className={t.done ? "line-through opacity-80" : ""}>{t.title}</span>
          </button>
          {side === "right" && <span aria-hidden className="hidden h-px w-5 border-t border-dashed border-ink/30 md:block" />}
        </li>
      ))}
    </ul>
  );
}

export function RoadmapMap({ r }: { r: RoadmapView }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const { step, topic } = useToggles();
  const open = r.milestones.find((m) => m.id === openId) ?? null;

  useEffect(() => {
    if (!openId) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpenId(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openId]);

  return (
    <div>
      <ul className="mb-4 flex flex-wrap gap-x-4 gap-y-1 text-xs text-claim" aria-label="Legend">
        <li><span className="mr-1 inline-block h-3 w-3 rounded bg-seal align-middle" />Done</li>
        <li><span className="mr-1 inline-block h-3 w-3 rounded border-2 border-ink bg-white align-middle" />Current step</li>
        <li><span className="mr-1 inline-block h-3 w-3 rounded border border-line bg-white align-middle" />Coming up</li>
        <li>Tap a step for resources. Tick topics as you study them.</li>
      </ul>

      <ol className="relative mx-auto max-w-4xl">
        <span aria-hidden className="absolute bottom-0 left-5 top-0 w-0.5 bg-line md:left-1/2 md:-translate-x-1/2" />
        <span aria-hidden className="absolute left-5 top-0 w-0.5 bg-seal md:left-1/2 md:-translate-x-1/2" style={{ height: `${r.progress.percent}%` }} />
        {r.milestones.map((m, i) => {
          const current = m.id === r.currentMilestoneId;
          const doneTopics = m.topics.filter((t) => t.done).length;
          const onToggle = (key: string, done: boolean) => topic.mutate({ id: m.id, key, done });
          const node = (
            <button
              type="button"
              onClick={() => setOpenId(m.id)}
              aria-label={`${m.skill}: open details and resources`}
              className={`relative z-10 w-full rounded-xl px-4 py-3 text-left shadow-sm transition md:w-72 ${
                m.done ? "bg-seal text-white" : current ? "border-2 border-ink bg-white" : "border border-line bg-white hover:border-ink/40"
              }`}
            >
              <span className="flex items-center gap-2">
                <span aria-hidden className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${m.done ? "bg-white text-seal" : "bg-ink text-white"}`}>{m.done ? "✓" : m.index}</span>
                <b className="min-w-0 flex-1 truncate text-base">{m.skill}</b>
              </span>
              <span className={`mt-1 block text-xs ${m.done ? "text-white/85" : "text-claim"}`}>
                {m.level === "deepen" ? "Build on your work" : "Start from the basics"}
                {m.topics.length > 0 && ` · ${doneTopics}/${m.topics.length} topics`}
              </span>
              {!m.done && (
                <span className="mt-1.5 flex flex-wrap gap-1.5">
                  <Badge variant={EVIDENCE[m.evidenceState].tone}>{EVIDENCE[m.evidenceState].text}</Badge>
                  {current && <Badge variant="verified">You are here</Badge>}
                </span>
              )}
            </button>
          );
          return (
            <li key={m.id} className="relative py-4 pl-12 md:grid md:grid-cols-[1fr_auto_1fr] md:items-center md:gap-6 md:pl-0">
              <div className="hidden md:flex md:justify-end">{i % 2 === 0 && <Topics m={m} side="left" onToggle={onToggle} />}</div>
              <div className="md:flex md:justify-center">{node}</div>
              <div className="hidden md:block">{i % 2 === 1 && <Topics m={m} side="right" onToggle={onToggle} />}</div>
              <div className="mt-2 md:hidden">
                <Topics m={m} side="below" onToggle={onToggle} />
              </div>
            </li>
          );
        })}
      </ol>

      {open && (
        <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label={`${open.skill} details`}>
          <button type="button" aria-label="Close details" className="absolute inset-0 bg-ink/40" onClick={() => setOpenId(null)} />
          <aside className="absolute inset-y-0 right-0 w-full max-w-md overflow-y-auto bg-white p-5 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs text-claim">Step {open.index} of {r.milestones.length}</p>
                <h2 className="text-xl font-semibold">{open.skill}</h2>
                <p className="mt-1 flex flex-wrap gap-1.5">
                  <Badge variant={EVIDENCE[open.evidenceState].tone}>{EVIDENCE[open.evidenceState].text}</Badge>
                  {open.done && <Badge variant="verified">Done</Badge>}
                </p>
              </div>
              <Button variant="outline" onClick={() => setOpenId(null)}>Close</Button>
            </div>

            <section className="mt-4 text-sm">
              <h3 className="font-semibold">Why this step</h3>
              <p className="mt-1">{open.whyItMatters}</p>
              {open.evidenceUsed.length > 0 && (
                <>
                  <p className="mt-2 text-xs font-medium">Based on your profile:</p>
                  <ul className="list-disc pl-5 text-xs text-claim">
                    {open.evidenceUsed.map((e, i) => (
                      <li key={i}>{e}</li>
                    ))}
                  </ul>
                </>
              )}
            </section>

            <section className="mt-5 text-sm">
              <h3 className="font-semibold">What to study</h3>
              <ul className="mt-2 space-y-1.5">
                {open.topics.map((t) => (
                  <li key={t.key}>
                    <label className="flex cursor-pointer items-start gap-2">
                      <input type="checkbox" className="mt-0.5 h-4 w-4" checked={t.done} onChange={(e) => topic.mutate({ id: open.id, key: t.key, done: e.target.checked })} />
                      <span className={t.done ? "text-claim line-through" : ""}>{t.title}</span>
                    </label>
                  </li>
                ))}
              </ul>
            </section>

            <section className="mt-5 text-sm">
              <h3 className="font-semibold">Where to learn</h3>
              {r.resourcesStatus === "pending" && (
                <div className="mt-2">
                  <Loader compact title="AI is finding more resources..." sub="Videos and blogs below are ready now." />
                </div>
              )}
              {open.resources.length === 0 && r.resourcesStatus !== "pending" && <p className="mt-1 text-claim">No resources saved for this skill yet.</p>}
              <ul className="mt-2 space-y-2">
                {open.resources.map((x, i) => (
                  <li key={`${x.url}-${i}`}>
                    <a href={x.url} target="_blank" rel="noopener noreferrer" className="block rounded-lg border border-line p-2.5 hover:border-ink/40">
                      <span className="flex flex-wrap items-center gap-1.5">
                        <Badge variant="unverified">{KIND_LABEL[x.kind]}</Badge>
                        {!x.verified && <Badge variant="attention">Opens a search</Badge>}
                      </span>
                      <span className="mt-1 block font-medium">{x.title}</span>
                      {x.provider && <span className="block text-xs text-claim">{x.provider}</span>}
                    </a>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-claim">Videos and blogs open a YouTube or site search for the topic, so you land on the real, popular results. The official doc is a fixed link.</p>
            </section>

            <section className="mt-5 rounded-lg bg-paper p-3 text-sm">
              <h3 className="font-semibold">Your task</h3>
              <p className="mt-1">{open.task.title}</p>
              <p className="mt-1 text-claim"><b>Deliverable:</b> {open.task.deliverable}</p>
              <p className="mt-1 text-claim"><b>You are done when:</b> {open.completionCheck}</p>
            </section>

            <MilestoneProof milestoneId={open.id} skill={open.skill} proof={open.proof ?? null} />

            <Button className="mt-5 w-full" variant={open.done ? "outline" : "default"} disabled={step.isPending} onClick={() => step.mutate({ id: open.id, done: !open.done })}>
              {open.done ? "Mark as not done" : "Mark this step done"}
            </Button>
          </aside>
        </div>
      )}
    </div>
  );
}
