import Link from "next/link";
import { Award } from "lucide-react";
import type { BadgesView } from "@/lib/api";
import { BadgeMedal } from "@/components/BadgeMedal";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/shared/EmptyState";

export function BadgesCard({ badges }: { badges: BadgesView | undefined }) {
  const recent = [...(badges?.badges ?? [])].sort((a, b) => (b.earnedAt ?? "").localeCompare(a.earnedAt ?? "")).slice(0, 3);
  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between">
        <CardTitle>Badges</CardTitle>
        {badges && badges.total > 0 && (
          <Button asChild variant="link" size="sm">
            <Link href="/student/badges">View all</Link>
          </Button>
        )}
      </CardHeader>
      <CardContent>
        {!badges ? (
          <Skeleton className="h-16" />
        ) : badges.total === 0 ? (
          <EmptyState compact icon={Award} title="No badges yet" description="Complete your first skill test to earn a badge. Each one marks that skill Verified." action={{ label: "Take a skill test", href: "/student/skills" }} className="border-0 bg-transparent p-0" />
        ) : (
          <ul className="space-y-2">
            {recent.map((b) => (
              <li key={b.skill} className="flex items-center gap-3">
                <BadgeMedal size={36} />
                <span className="min-w-0 text-sm">
                  <b className="block truncate">{b.skill}</b>
                  <span className="metric text-xs text-muted-foreground">{b.percent}%</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
