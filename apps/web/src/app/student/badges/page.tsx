"use client";
import Link from "next/link";
import { Award } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { BadgeMedal } from "@/components/BadgeMedal";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/shared/EmptyState";
import { Loading } from "@/components/shared/Loader";
import { PageHeader } from "@/components/shared/PageHeader";
import { fmtDay } from "@/components/wizard";

interface Badges {
  total: number;
  badges: Array<{ skill: string; category: string; percent: number; earnedAt: string | null; attempts: number }>;
}
interface Overview {
  passPercent: number;
  skills: Array<{ name: string; passed: boolean }>;
}

export default function BadgesPage() {
  const badges = useQuery({ queryKey: ["badges"], queryFn: () => api<Badges>("/me/badges") });
  const overview = useQuery({ queryKey: ["skill-tests"], queryFn: () => api<Overview>("/me/skill-tests") });
  if (!badges.data || !overview.data) return <Loading />;
  const earned = new Set(badges.data.badges.map((b) => b.skill.toLowerCase()));
  const locked = overview.data.skills.filter((s) => !earned.has(s.name.toLowerCase()));
  return (
    <>
      <PageHeader title="Badges" hint={`Pass a skill test with ${overview.data.passPercent}% or more to earn that skill's badge. Each badge means the skill is Verified.`}>
        <Button asChild>
          <Link href="/student/skills">Take a skill test</Link>
        </Button>
      </PageHeader>

      <Card className="flex items-center gap-4 p-5">
        <p className="text-4xl font-semibold leading-none">{badges.data.total}</p>
        <p className="text-sm text-claim">{badges.data.total === 1 ? "badge earned" : "badges earned"}</p>
      </Card>

      {badges.data.total === 0 ? (
        <EmptyState icon={Award} title="No badges yet" description="Complete your first skill test to earn a badge. Each badge marks that skill Verified." action={{ label: "Take a skill test", href: "/student/skills" }} />
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {badges.data.badges.map((b) => (
            <li key={b.skill}>
              <Card className="flex items-center gap-4 p-5">
                <BadgeMedal />
                <div className="min-w-0">
                  <p className="truncate text-lg font-semibold">{b.skill}</p>
                  <p className="text-sm text-claim">Score {b.percent}%</p>
                  <p className="text-xs text-claim">
                    {b.earnedAt ? `Earned ${fmtDay(b.earnedAt)}` : "Earned"} · {b.attempts} {b.attempts === 1 ? "attempt" : "attempts"}
                  </p>
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}

      {locked.length > 0 && (
        <section>
          <h2 className="mb-2 text-base font-semibold">Still to earn</h2>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {locked.map((s) => (
              <li key={s.name}>
                <Link href={`/student/skills?skill=${encodeURIComponent(s.name)}`} className="flex items-center gap-3 rounded-xl border border-dashed border-line bg-white/60 p-4 hover:border-ink/40">
                  <BadgeMedal locked size={44} />
                  <span>
                    <span className="block font-medium">{s.name}</span>
                    <span className="block text-xs text-claim">Take the test</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
