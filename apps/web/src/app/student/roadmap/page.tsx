"use client";
import Link from "next/link";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { Button, Empty, Loader } from "@/components/ui/primitives";
import { RoadmapMap, useRoadmap } from "@/components/RoadmapMap";
import { fmtDate } from "@/components/wizard";

export default function RoadmapPage() {
  const qc = useQueryClient();
  const q = useRoadmap();
  const regenerate = useMutation({
    mutationFn: () => api("/me/roadmap/generate", { body: {} }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["roadmap"] }),
  });

  if (q.isLoading) return <Loader title="Loading your roadmap..." />;
  if (regenerate.isPending) return <Loader title="Building your roadmap..." sub="Matching your skills, projects and achievements to your target role. This can take up to a minute." />;
  const r = q.data?.roadmap ?? null;

  if (!r || r.status === "failed") {
    return (
      <div className="space-y-3">
        <h1 className="text-2xl font-semibold">My roadmap</h1>
        <Empty>{r?.status === "failed" ? "Your last attempt to build a roadmap did not work. Your profile is saved." : "You do not have a roadmap yet."}</Empty>
        {r?.error && <p className="rounded-lg bg-alarm-soft p-2 text-sm text-alarm">{r.error}</p>}
        <Button variant="seal" onClick={() => regenerate.mutate()}>
          {r ? "Try again" : "Build my roadmap"}
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div>
        <Link href="/student" className="text-sm text-claim underline">
          Back to dashboard
        </Link>
        <h1 className="mt-1 text-2xl font-semibold">Roadmap: {r.targetRole}</h1>
        {r.summary && <p className="mt-1 text-sm">{r.summary}</p>}
        <div className="mt-3" aria-label={`${r.progress.done} of ${r.progress.total} steps done`}>
          <div className="h-2 rounded-full bg-line">
            <div className="h-2 rounded-full bg-seal" style={{ width: `${r.progress.percent}%` }} />
          </div>
          <p className="mt-1 text-xs text-claim">
            {r.progress.done} of {r.progress.total} steps done ({r.progress.percent}%).{" "}
            {r.source === "template" ? "Built from your profile with Praman's offline template (no AI model)." : "Written by an AI model from your profile."} Saved {fmtDate(r.generatedAt)}.
          </p>
        </div>
      </div>

      {r.updateAvailable && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-lapse-soft p-3 text-sm text-lapse">
          <span>Your profile, target role or practice results changed. Update the roadmap? Finished steps for the same skills are kept.</span>
          <Button variant="outline" onClick={() => regenerate.mutate()}>
            Update roadmap
          </Button>
        </div>
      )}

      <RoadmapMap r={r} />
    </div>
  );
}
