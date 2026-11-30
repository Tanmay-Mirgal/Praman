"use client";
import Link from "next/link";
import { Map as MapIcon } from "lucide-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { PageHeader } from "@/components/shared/PageHeader";
import { EmptyState } from "@/components/shared/EmptyState";
import { Loader } from "@/components/shared/Loader";
import { RoadmapMap, useRoadmap } from "@/components/RoadmapMap";
import { fmtDate } from "@/components/wizard";

export function RoadmapScreen() {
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
        <PageHeader title="My roadmap" />
        <EmptyState
          icon={MapIcon}
          title={r?.status === "failed" ? "Your last roadmap attempt did not work" : "You do not have a roadmap yet"}
          description={r?.status === "failed" ? "Your profile is saved. Try building it again." : "A step-by-step plan built from the skills, projects and achievements on your profile."}
          action={{ label: r ? "Try again" : "Build my roadmap", onClick: () => regenerate.mutate() }}
        />
        {r?.error && <p className="rounded-lg bg-blocked-soft p-2 text-sm text-blocked-fg">{r.error}</p>}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title={`Roadmap: ${r.targetRole}`}
        hint={r.summary || undefined}
        eyebrow={
          <Link href="/dashboard" className="underline-offset-2 hover:underline">
            Back to dashboard
          </Link>
        }
      />
      <div aria-label={`${r.progress.done} of ${r.progress.total} steps done`}>
        <Progress value={r.progress.percent} aria-label="Roadmap progress" />
        <p className="mt-1.5 text-xs text-muted-foreground">
          <span className="metric">{r.progress.done}</span> of <span className="metric">{r.progress.total}</span> steps done (<span className="metric">{r.progress.percent}%</span>).{" "}
          {r.source === "template" ? "Built from your profile with Praman's offline template (no AI model)." : "Written by an AI model from your profile."} Saved {fmtDate(r.generatedAt)}.
        </p>
      </div>

      {r.updateAvailable && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-attention/30 bg-attention-soft p-3 text-sm text-attention-fg">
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
