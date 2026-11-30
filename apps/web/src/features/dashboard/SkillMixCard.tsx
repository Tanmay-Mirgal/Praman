import Link from "next/link";
import { Layers } from "lucide-react";
import type { ProfileView } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/shared/EmptyState";
import { editStep } from "@/features/profile/hooks";

type Tier = "verified" | "project_backed" | "claimed";
const tierOf = (s: ProfileView["skills"][number]): Tier => s.tier ?? (s.status === "verified" ? "verified" : s.status === "evidence_linked" ? "project_backed" : "claimed");

const TIERS: Array<{ id: Tier; label: string; bar: string; dot: string }> = [
  { id: "verified", label: "Verified", bar: "bg-verified", dot: "bg-verified" },
  { id: "project_backed", label: "Project-backed", bar: "bg-project", dot: "bg-project" },
  { id: "claimed", label: "Claimed", bar: "bg-unverified/60", dot: "bg-unverified" },
];

/** How the whole skill list splits across the three proof tiers, with the strongest skills named. */
export function SkillMixCard({ profile }: { profile: ProfileView }) {
  const skills = profile.skills;
  const counts: Record<Tier, number> = { verified: 0, project_backed: 0, claimed: 0 };
  skills.forEach((s) => (counts[tierOf(s)] += 1));
  const verifiedNames = skills.filter((s) => tierOf(s) === "verified").slice(0, 6);
  return (
    <Card className="h-full">
      <CardHeader className="flex-row items-center justify-between">
        <CardTitle>Skill proof mix</CardTitle>
        <Button asChild variant="link" size="sm">
          <Link href="/student/skills">Open skills</Link>
        </Button>
      </CardHeader>
      <CardContent className="space-y-5">
        {skills.length === 0 ? (
          <EmptyState compact icon={Layers} title="No skills yet" description="Add what you know and Praman shows how much of it is proven." action={{ label: "Add skills", href: editStep(3) }} className="border-0 bg-transparent p-0" />
        ) : (
          <>
            <div className="flex h-3 overflow-hidden rounded-full bg-secondary" role="img" aria-label={TIERS.map((t) => `${counts[t.id]} ${t.label}`).join(", ")}>
              {TIERS.map((t) => (counts[t.id] ? <div key={t.id} className={t.bar} style={{ width: `${(counts[t.id] / skills.length) * 100}%` }} /> : null))}
            </div>
            <dl className="grid grid-cols-3 gap-3">
              {TIERS.map((t) => (
                <div key={t.id}>
                  <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <i aria-hidden className={`size-2 rounded-full ${t.dot}`} />
                    {t.label}
                  </dt>
                  <dd className="metric mt-1 text-2xl font-medium leading-none">{counts[t.id]}</dd>
                </div>
              ))}
            </dl>
            {verifiedNames.length > 0 && (
              <ul className="flex flex-wrap gap-1.5">
                {verifiedNames.map((s) => (
                  <li key={s.name} className="rounded-md bg-verified-soft px-2 py-0.5 text-xs font-medium text-verified-fg">
                    {s.name}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
