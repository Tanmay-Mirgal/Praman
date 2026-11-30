"use client";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import type { ProfileView, RoadmapView } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Loader } from "@/components/shared/Loader";
import { nextAction } from "@/features/roadmap/hooks";
import { useBuildRoadmap } from "@/features/roadmap/hooks";

/** The single recommended next step: the active roadmap step, else the next skill to verify. Dark hero so it is the first thing seen. */
export function NextActionCard({ profile, roadmap }: { profile: ProfileView; roadmap: RoadmapView | null }) {
  const build = useBuildRoadmap();
  const a = nextAction(profile, roadmap);
  return (
    <section className="relative flex h-full flex-col justify-between gap-6 overflow-hidden rounded-2xl border border-sidebar-border bg-sidebar p-6 text-sidebar-foreground md:p-8">
      <div className="bg-grid-dark pointer-events-none absolute inset-0" />
      <div className="pointer-events-none absolute -right-20 -top-24 size-72 rounded-full bg-primary/30 blur-3xl" />
      <div className="relative">
        <p className="metric text-xs uppercase tracking-[0.18em] text-white/50">Next action</p>
        <h2 className="mt-3 max-w-xl text-2xl font-semibold leading-tight tracking-tight text-white md:text-3xl">{a.title}</h2>
        <p className="mt-2 max-w-xl text-sm text-sidebar-muted">{a.detail}</p>
        {roadmap?.status === "failed" && roadmap.error && <p className="mt-3 rounded-lg bg-blocked-soft p-2 text-sm text-blocked-fg">{roadmap.error}</p>}
      </div>
      <div className="relative space-y-4">
        {a.progress && (
          <div>
            <div className="mb-1.5 flex items-baseline justify-between">
              <span className="text-xs text-white/50">Roadmap</span>
              <span className="metric text-sm text-white">
                {a.progress.done}/{a.progress.total} <span className="text-white/45">steps</span>
              </span>
            </div>
            <Progress value={a.progress.percent} className="h-1.5 bg-white/10" aria-label={`${a.progress.done} of ${a.progress.total} roadmap steps done`} />
          </div>
        )}
        {build.isPending ? (
          <Loader compact title="Building your roadmap..." sub="This can take up to a minute." />
        ) : a.href ? (
          <Button asChild size="lg" className="bg-white text-sidebar hover:bg-white/90">
            <Link href={a.href}>
              {a.cta}
              <ArrowRight aria-hidden />
            </Link>
          </Button>
        ) : (
          <Button size="lg" className="bg-white text-sidebar hover:bg-white/90" onClick={() => build.mutate()}>
            {a.cta}
          </Button>
        )}
      </div>
    </section>
  );
}
