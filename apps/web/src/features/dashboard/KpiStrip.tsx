import { Award, BadgeCheck, Briefcase, Mic } from "lucide-react";
import type { BadgesView, ProfileView, StudentDrive } from "@/lib/api";
import type { Dashboard } from "@/features/mock-interview/schemas/types";
import { Skeleton } from "@/components/ui/skeleton";
import { StatCard } from "@/components/shared/StatCard";

/** Four numbers that say where the student stands. Each fills in as its data arrives; none is invented. */
export function KpiStrip({ profile, drives, badges, mock }: { profile: ProfileView; drives: StudentDrive[] | undefined; badges: BadgesView | undefined; mock: Dashboard | undefined }) {
  const { readiness } = profile;
  const open = drives?.filter((d) => d.open) ?? [];
  const qualified = open.filter((d) => d.eligibility.verdict === "eligible" && !d.application).length;
  const avg = mock?.stats.averageOverall;
  return (
    <section aria-label="Your numbers" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <StatCard icon={BadgeCheck} tone="verified" label="Skills verified" value={`${readiness.verified}/${readiness.total}`} hint={readiness.next ? `Next: ${readiness.next}` : "Every core skill is verified"} />
      {drives ? (
        <StatCard icon={Briefcase} tone="progress" label="Drives you qualify for" value={qualified} hint={`${open.length} open ${open.length === 1 ? "drive" : "drives"} right now`} />
      ) : (
        <Skeleton className="h-[7.25rem]" />
      )}
      {mock ? (
        <StatCard icon={Mic} tone="attention" label="Mock interview average" value={avg === null || avg === undefined ? "-" : Math.round(avg)} hint={`${mock.stats.completed} completed`} />
      ) : (
        <Skeleton className="h-[7.25rem]" />
      )}
      {badges ? <StatCard icon={Award} tone="neutral" label="Badges earned" value={badges.total} hint="Each marks a verified skill" /> : <Skeleton className="h-[7.25rem]" />}
    </section>
  );
}
