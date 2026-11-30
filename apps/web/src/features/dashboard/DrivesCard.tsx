import Link from "next/link";
import { Briefcase, CalendarDays } from "lucide-react";
import type { StudentDrive, UpcomingInterview } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/shared/EmptyState";
import { fmtDate, fmtDay } from "@/components/wizard";

export function DrivesCard({ drives, interview }: { drives: StudentDrive[] | undefined; interview: UpcomingInterview | null }) {
  const open = drives?.filter((d) => d.open) ?? [];
  const qualified = open.filter((d) => d.eligibility.verdict === "eligible" && !d.application);
  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between">
        <CardTitle>Placement drives</CardTitle>
        {open.length > 0 && (
          <Button asChild variant="link" size="sm">
            <Link href="/student/drives">View all</Link>
          </Button>
        )}
      </CardHeader>
      <CardContent className="space-y-3">
        {interview && (
          <Link href="/student/interviews" className="flex items-start gap-2.5 rounded-lg bg-progress-soft p-2.5 text-sm text-progress-fg transition-colors hover:bg-progress-soft/70">
            <CalendarDays className="mt-0.5 size-4 shrink-0" />
            <span>
              Interview with <b>{interview.company}</b> ({interview.roleTitle}) on {fmtDate(interview.start)}.
              <span className="mt-0.5 block text-xs underline-offset-2">Open your calendar to join</span>
            </span>
          </Link>
        )}
        {!drives ? (
          <Skeleton className="h-16" />
        ) : open.length === 0 ? (
          <EmptyState compact icon={Briefcase} title="No open drives right now" description="Your placement officer publishes drives here. Verified skills decide which ones you qualify for." action={{ label: "Verify a skill", href: "/student/skills" }} className="border-0 bg-transparent p-0" />
        ) : (
          <>
            <p className="text-sm">
              You qualify for <span className="metric font-medium">{qualified.length}</span> of <span className="metric">{open.length}</span> open {open.length === 1 ? "drive" : "drives"}.
            </p>
            <ul className="space-y-2">
              {open.slice(0, 3).map((d) => (
                <li key={d.id} className="flex items-center justify-between gap-2 rounded-lg border p-2.5 text-sm">
                  <span className="min-w-0">
                    <b className="block truncate">{d.company}</b>
                    <span className="block truncate text-xs text-muted-foreground">
                      {d.roleTitle}
                      {d.deadline ? ` · apply by ${fmtDay(d.deadline)}` : ""}
                    </span>
                  </span>
                  <Badge variant={d.application ? "primary" : d.eligibility.verdict === "eligible" ? "verified" : d.eligibility.verdict === "needs_confirmation" ? "attention" : "unverified"}>
                    {d.application ? "Applied" : d.eligibility.verdict === "eligible" ? "Eligible" : d.eligibility.verdict === "needs_confirmation" ? "Needs confirmation" : "Not eligible"}
                  </Badge>
                </li>
              ))}
            </ul>
          </>
        )}
      </CardContent>
    </Card>
  );
}
