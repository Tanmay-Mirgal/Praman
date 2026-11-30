"use client";
import { useMemo, useState } from "react";
import { BarChart3, Layers, Target, Users } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Loading } from "@/components/shared/Loader";
import { PageHeader } from "@/components/shared/PageHeader";
import { StatCard } from "@/components/shared/StatCard";
import { useDemand, useHeatmap } from "../hooks/useCohort";
import type { HeatBy } from "../schemas/types";
import { DemandAlignment } from "./DemandAlignment";
import { GainReport } from "./GainReport";
import { Heatmap } from "./Heatmap";
import { InterventionPlanner } from "./InterventionPlanner";

/** Cohort planning: which in-demand skills each branch or batch can prove, and how that compares with what recruiters ask for. */
export function CohortScreen() {
  const [by, setBy] = useState<HeatBy>("branch");
  const heat = useHeatmap(by);
  const demand = useDemand();

  // Headline numbers are derived from the same responses the panels below show; nothing is fetched twice.
  const summary = useMemo(() => {
    const h = heat.data;
    if (!h) return null;
    const shown = h.cells.filter((c) => !c.suppressed && c.pct !== null);
    const avg = shown.length ? Math.round(shown.reduce((n, c) => n + (c.pct ?? 0), 0) / shown.length) : null;
    const students = h.groups.length && h.skills.length ? h.groups.reduce((n, g) => n + (h.cells.find((c) => c.group === g && c.skill === h.skills[0])?.students ?? 0), 0) : 0;
    return { groups: h.groups.length, skills: h.skills.length, avg, students };
  }, [heat.data]);
  const biggestGap = useMemo(() => {
    const gaps = (demand.data?.skills ?? []).filter((s) => s.gap !== null && s.gap > 0).sort((a, b) => (b.gap ?? 0) - (a.gap ?? 0));
    return gaps[0] ?? null;
  }, [demand.data]);

  return (
    <div className="space-y-6">
      <PageHeader title="Cohort skills" hint="Verified share of your students for the skills your drives ask for. Expired proofs do not count." />

      <section aria-label="Summary" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard icon={Users} tone="progress" label="Students covered" value={summary ? summary.students : "-"} hint={by === "branch" ? `${summary?.groups ?? 0} branches` : `${summary?.groups ?? 0} batches`} />
        <StatCard icon={Layers} tone="neutral" label="Skills tracked" value={summary ? summary.skills : "-"} hint="Asked for by your published drives" />
        <StatCard icon={BarChart3} tone="verified" label="Average verified" value={summary?.avg == null ? "-" : `${summary.avg}%`} hint="Across cells with enough students" />
        <StatCard icon={Target} tone="attention" label="Biggest gap" value={biggestGap ? `${biggestGap.gap} pts` : "-"} hint={biggestGap ? biggestGap.skill : "No gap between demand and proof"} />
      </section>

      <Card>
        <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle>Skill gap heatmap</CardTitle>
            <CardDescription>Greener means more of the group can prove the skill.</CardDescription>
          </div>
          <Tabs value={by} onValueChange={(v) => setBy(v as HeatBy)}>
            <TabsList aria-label="Group by" className="gap-1 rounded-lg border bg-secondary p-1">
              {(["branch", "batch"] as const).map((b) => (
                <TabsTrigger key={b} value={b} className="rounded-md border-b-0 px-3 py-1 capitalize data-[active]:bg-card data-[active]:shadow-sm">
                  By {b}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </CardHeader>
        <CardContent>
          {heat.isLoading ? <Loading /> : heat.data ? <Heatmap data={heat.data} /> : <p role="alert" className="text-sm text-destructive">Could not load the heatmap.</p>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Industry demand vs your students</CardTitle>
          <CardDescription>What recruiters ask for, next to what your students can prove.</CardDescription>
        </CardHeader>
        <CardContent>{demand.isLoading ? <Loading /> : demand.data ? <DemandAlignment data={demand.data} /> : <p role="alert" className="text-sm text-destructive">Could not load demand.</p>}</CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Recommended sessions</CardTitle>
            <CardDescription>The biggest gaps between demand and proof.</CardDescription>
          </CardHeader>
          <CardContent>
            <InterventionPlanner />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Session results</CardTitle>
            <CardDescription>What changed for the students who attended.</CardDescription>
          </CardHeader>
          <CardContent>
            <GainReport />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
