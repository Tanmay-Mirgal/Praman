"use client";
import { Skeleton } from "@/components/ui/skeleton";
import { BadgesCard } from "@/features/dashboard/BadgesCard";
import { DrivesCard } from "@/features/dashboard/DrivesCard";
import { useDashboard } from "@/features/dashboard/hooks";
import { InterviewCard } from "@/features/dashboard/InterviewCard";
import { KpiStrip } from "@/features/dashboard/KpiStrip";
import { MockInterviewCard } from "@/features/dashboard/MockInterviewCard";
import { NextActionCard } from "@/features/dashboard/NextActionCard";
import { SkillMixCard } from "@/features/dashboard/SkillMixCard";
import { WelcomeHeader } from "@/features/dashboard/WelcomeHeader";
import { ReadinessCard } from "@/features/skills/components/ReadinessCard";

export function DashboardScreen() {
  const d = useDashboard();
  if (!d.ready || !d.profile) {
    return (
      <div className="space-y-6" aria-busy>
        <Skeleton className="h-16 w-2/3" />
        <div className="grid gap-4 lg:grid-cols-12">
          <Skeleton className="h-64 lg:col-span-8" />
          <Skeleton className="h-64 lg:col-span-4" />
        </div>
        <Skeleton className="h-28" />
      </div>
    );
  }
  return (
    <>
      <WelcomeHeader profile={d.profile} />
      {/* Bento: a wide hero and a readiness block, a KPI strip, then uneven rows so no row repeats the one above. */}
      <div className="grid gap-4 lg:grid-cols-12">
        <div className="lg:col-span-8">
          <NextActionCard profile={d.profile} roadmap={d.roadmap} />
        </div>
        <div className="lg:col-span-4">
          <ReadinessCard profile={d.profile} />
        </div>

        <div className="lg:col-span-12">
          <KpiStrip profile={d.profile} drives={d.drives} badges={d.badges} mock={d.mock} />
        </div>

        <div className="lg:col-span-7">
          <DrivesCard drives={d.drives} interview={null} />
        </div>
        <div className="grid gap-4 lg:col-span-5">
          <InterviewCard interview={d.upcomingInterview} />
          <MockInterviewCard mock={d.mock} />
        </div>

        <div className="lg:col-span-7">
          <SkillMixCard profile={d.profile} />
        </div>
        <div className="lg:col-span-5">
          <BadgesCard badges={d.badges} />
        </div>
      </div>
    </>
  );
}
