"use client";
import { Skeleton } from "@/components/ui/skeleton";
import { BadgesCard } from "@/features/dashboard/BadgesCard";
import { DrivesCard } from "@/features/dashboard/DrivesCard";
import { useDashboard } from "@/features/dashboard/hooks";
import { MockInterviewCard } from "@/features/dashboard/MockInterviewCard";
import { NextActionCard } from "@/features/dashboard/NextActionCard";
import { WelcomeHeader } from "@/features/dashboard/WelcomeHeader";
import { ReadinessCard } from "@/features/skills/components/ReadinessCard";

export function DashboardScreen() {
  const d = useDashboard();
  if (!d.ready || !d.profile) {
    return (
      <div className="space-y-6" aria-busy>
        <Skeleton className="h-16 w-2/3" />
        <div className="grid gap-4 lg:grid-cols-5">
          <Skeleton className="h-48 lg:col-span-3" />
          <Skeleton className="h-48 lg:col-span-2" />
        </div>
      </div>
    );
  }
  return (
    <>
      <WelcomeHeader profile={d.profile} />
      <div className="grid gap-4 lg:grid-cols-6">
        <div className="lg:col-span-4">
          <NextActionCard profile={d.profile} roadmap={d.roadmap} />
        </div>
        <div className="lg:col-span-2">
          <ReadinessCard profile={d.profile} />
        </div>
      </div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3 [&>*]:transition-colors [&>*:hover]:border-foreground/20">
        <DrivesCard drives={d.drives} interview={d.upcomingInterview} />
        <MockInterviewCard mock={d.mock} />
        <BadgesCard badges={d.badges} />
      </div>
    </>
  );
}
