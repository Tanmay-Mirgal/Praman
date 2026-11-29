"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Loading } from "@/components/shared/Loader";
import { PageHeader } from "@/components/shared/PageHeader";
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
  return (
    <div className="space-y-6">
      <PageHeader title="Cohort skills" hint="Verified share of your students for the skills your drives ask for. Expired proofs do not count." />
      <Card>
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
          <CardTitle>Skill gap heatmap</CardTitle>
          <div role="tablist" aria-label="Group by" className="flex gap-1">
            {(["branch", "batch"] as const).map((b) => (
              <Button key={b} role="tab" aria-selected={by === b} size="sm" variant={by === b ? "default" : "outline"} onClick={() => setBy(b)}>
                By {b}
              </Button>
            ))}
          </div>
        </CardHeader>
        <CardContent>
          {heat.isLoading ? <Loading /> : heat.data ? <Heatmap data={heat.data} /> : <p role="alert" className="text-sm text-destructive">Could not load the heatmap.</p>}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Industry demand vs your students</CardTitle>
        </CardHeader>
        <CardContent>{demand.isLoading ? <Loading /> : demand.data ? <DemandAlignment data={demand.data} /> : <p role="alert" className="text-sm text-destructive">Could not load demand.</p>}</CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Recommended sessions</CardTitle>
        </CardHeader>
        <CardContent>
          <InterventionPlanner />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Session results</CardTitle>
        </CardHeader>
        <CardContent>
          <GainReport />
        </CardContent>
      </Card>
    </div>
  );
}
