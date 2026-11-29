"use client";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import type { ProfileView, RoadmapView } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Loader } from "@/components/shared/Loader";
import { nextAction } from "@/features/roadmap/hooks";
import { useBuildRoadmap } from "@/features/roadmap/hooks";

/** The single recommended next step: the active roadmap step, else the next skill to verify. */
export function NextActionCard({ profile, roadmap }: { profile: ProfileView; roadmap: RoadmapView | null }) {
  const build = useBuildRoadmap();
  const a = nextAction(profile, roadmap);
  return (
    <Card className="border-primary/30 bg-primary-soft/40">
      <CardContent className="flex h-full flex-col gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-primary">Next action</p>
          <h2 className="mt-1 text-lg font-semibold">{a.title}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{a.detail}</p>
          {roadmap?.status === "failed" && roadmap.error && <p className="mt-2 rounded-lg bg-blocked-soft p-2 text-sm text-blocked-fg">{roadmap.error}</p>}
        </div>
        {a.progress && (
          <div>
            <Progress value={a.progress.percent} aria-label={`${a.progress.done} of ${a.progress.total} roadmap steps done`} />
            <p className="metric mt-1.5 text-xs text-muted-foreground">
              {a.progress.done}/{a.progress.total} steps done
            </p>
          </div>
        )}
        {build.isPending ? (
          <Loader compact title="Building your roadmap..." sub="This can take up to a minute." />
        ) : (
          <div className="mt-auto">
            {a.href ? (
              <Button asChild>
                <Link href={a.href}>
                  {a.cta}
                  <ArrowRight aria-hidden />
                </Link>
              </Button>
            ) : (
              <Button onClick={() => build.mutate()}>{a.cta}</Button>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
