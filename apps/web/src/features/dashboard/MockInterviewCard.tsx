import Link from "next/link";
import { Mic } from "lucide-react";
import type { Dashboard } from "@/features/mock-interview/schemas/types";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/shared/EmptyState";

export function MockInterviewCard({ mock }: { mock: Dashboard | undefined }) {
  const last = mock?.recent[0];
  return (
    <Card>
      <CardHeader>
        <CardTitle>AI Mock Interview</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {!mock ? (
          <Skeleton className="h-16" />
        ) : mock.active ? (
          <>
            <p className="text-sm">You have an interview in progress.</p>
            <Button asChild size="sm" variant="outline">
              <Link href={`/student/practice/${mock.active.id}`}>Resume interview</Link>
            </Button>
          </>
        ) : last ? (
          <>
            <div className="flex items-baseline gap-4">
              {last.overall !== null && (
                <div>
                  <p className="metric text-3xl font-medium leading-none">{Math.round(last.overall)}</p>
                  <p className="mt-1 text-xs text-muted-foreground">last overall score</p>
                </div>
              )}
              <p className="text-sm text-muted-foreground">
                <span className="metric">{mock.stats.completed}</span> completed
              </p>
            </div>
            <Button asChild variant="outline" size="sm">
              <Link href="/student/practice">Practice again</Link>
            </Button>
          </>
        ) : (
          <EmptyState compact icon={Mic} title="Rehearse the real process" description="Aptitude, a coding round and a live voice interview, scored for practice only." action={{ label: "Start a mock interview", href: "/student/practice" }} className="border-0 bg-transparent p-0" />
        )}
      </CardContent>
    </Card>
  );
}
