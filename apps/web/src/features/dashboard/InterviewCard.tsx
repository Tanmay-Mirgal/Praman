"use client";
import Link from "next/link";
import { CalendarDays, Video } from "lucide-react";
import type { UpcomingInterview } from "@/lib/api";
// Deep import: the shared package index pulls node:crypto, which the browser bundle cannot build.
import { joinWindow } from "@praman/shared/src/calendar";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/shared/EmptyState";

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

/** The next scheduled interview, with a Join button that opens 15 minutes early. */
export function InterviewCard({ interview }: { interview: UpcomingInterview | null }) {
  if (!interview) {
    return (
      <Card>
        <CardContent>
          <EmptyState compact icon={CalendarDays} title="No interview scheduled" description="When an officer schedules one it shows here with a join link." action={{ label: "Open calendar", href: "/student/interviews" }} className="border-0 bg-transparent p-0" />
        </CardContent>
      </Card>
    );
  }
  const w = joinWindow(interview.start, interview.end);
  const canJoin = w.state === "open" && interview.meetingUrl;
  return (
    <Card className="border-progress/30 bg-progress-soft/40">
      <CardContent className="space-y-3">
        <p className="metric text-xs uppercase tracking-[0.14em] text-progress-fg">Next interview</p>
        <div>
          <p className="text-lg font-semibold leading-tight">{interview.company}</p>
          <p className="text-sm text-muted-foreground">{interview.roleTitle}</p>
        </div>
        <p className="metric text-sm">{when(interview.start)}</p>
        <div className="flex flex-wrap gap-2">
          {canJoin ? (
            <Button asChild size="sm">
              <a href={interview.meetingUrl} target="_blank" rel="noopener noreferrer">
                <Video aria-hidden /> Join now
              </a>
            </Button>
          ) : (
            <Button size="sm" disabled>
              <Video aria-hidden /> {w.state === "early" ? `Opens ${w.opensAt.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}` : "Ended"}
            </Button>
          )}
          <Button asChild size="sm" variant="outline">
            <Link href="/student/interviews">Calendar</Link>
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
