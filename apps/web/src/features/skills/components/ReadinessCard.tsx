import Link from "next/link";
import { Target } from "lucide-react";
import type { ProfileView } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/shared/EmptyState";
import { editStep } from "@/features/profile/hooks";

function Ring({ percent }: { percent: number }) {
  const r = 34;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative size-28 shrink-0" role="img" aria-label={`${percent}% ready`}>
      <svg viewBox="0 0 80 80" className="size-full -rotate-90">
        <circle cx="40" cy="40" r={r} fill="none" strokeWidth="7" className="stroke-secondary" />
        <circle cx="40" cy="40" r={r} fill="none" strokeWidth="7" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - percent / 100)} className="stroke-verified" />
      </svg>
      <span className="metric absolute inset-0 flex items-center justify-center text-lg font-medium">{percent}%</span>
    </div>
  );
}

/** Verified vs pending core skills. With nothing verified yet it invites the first verification instead of showing a dead 0%. */
export function ReadinessCard({ profile }: { profile: ProfileView }) {
  const { readiness, skills, user } = profile;
  const pending = skills.filter((s) => s.status !== "verified").length;
  const verifyHref = readiness.next ? `/student/skills?skill=${encodeURIComponent(readiness.next)}` : "/student/skills";
  return (
    <Card className="h-full">
      <CardHeader>
        <CardTitle>{user.targetRole ?? "Role"} readiness</CardTitle>
      </CardHeader>
      <CardContent>
        {skills.length === 0 ? (
          <EmptyState compact icon={Target} title="No skills on your profile yet" description="Add the skills you know so Praman can show what is proven and what is next." action={{ label: "Add skills", href: editStep(3) }} className="border-0 bg-transparent p-0" />
        ) : readiness.verified === 0 ? (
          <div className="space-y-3">
            <p className="text-sm">
              <span className="metric font-medium">
                0 of {readiness.total}
              </span>{" "}
              core skills verified.
              {readiness.next ? ` Start ${readiness.next} verification.` : ""}
            </p>
            <p className="text-xs text-muted-foreground">{pending} skills are waiting for proof. A skill test with 80% or more makes one Verified.</p>
            <Button asChild size="sm" variant="outline">
              <Link href={verifyHref}>{readiness.next ? `Start ${readiness.next} verification` : "Take a skill test"}</Link>
            </Button>
          </div>
        ) : (
          <div className="flex items-center gap-5">
            <Ring percent={readiness.percent} />
            <div className="min-w-0 space-y-1 text-sm">
              <p>
                <span className="metric font-medium">
                  {readiness.verified}/{readiness.total}
                </span>{" "}
                core skills verified
              </p>
              <p className="text-muted-foreground">
                <span className="metric">{pending}</span> pending verification
              </p>
              {readiness.next && (
                <Button asChild variant="link" size="sm">
                  <Link href={verifyHref}>Next: verify {readiness.next}</Link>
                </Button>
              )}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
