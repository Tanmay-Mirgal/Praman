import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { NEXT_STEP_TEXT, TIER_WORD, type FitSkill, type Gap, type GapTier } from "../schemas/types";

const DOT: Record<GapTier, string> = { verified: "bg-verified", project_backed: "bg-project", claimed: "bg-unverified", expired: "bg-expired", missing: "border border-muted-foreground/60 bg-transparent" };
const CHIP: Record<GapTier, string> = {
  verified: "border-verified/30 bg-verified-soft text-verified-fg",
  project_backed: "border-project/30 bg-project-soft text-project-fg",
  claimed: "bg-surface text-unverified-fg",
  expired: "border-expired/30 bg-expired-soft text-expired-fg",
  missing: "border-dashed bg-transparent text-muted-foreground",
};
const ORDER: GapTier[] = ["verified", "project_backed", "claimed", "expired", "missing"];
const HREF = { refresh: "/student/skills", add: "/profile", verify: "/student/skills" } as const;

/** Each required skill with its tier as a dot and a word (never colour alone), a stacked bar of the whole gap, then the one next step. */
export function GapBreakdown({ skills, gap }: { skills: FitSkill[]; gap: Gap }) {
  const required = skills.filter((s) => s.kind === "required");
  const preferred = skills.filter((s) => s.kind === "preferred");
  const counts = ORDER.map((t) => [t, required.filter((s) => s.tier === t).length] as const).filter(([, n]) => n > 0);
  const chip = (s: FitSkill) => (
    <li key={s.skill} className={cn("flex items-center gap-1.5 rounded-lg border px-2 py-1 text-xs", CHIP[s.tier])}>
      <i aria-hidden className={cn("size-2 shrink-0 rounded-full", DOT[s.tier])} />
      <span className="font-medium">{s.skill}</span>
      <span className="opacity-70">{TIER_WORD[s.tier]}</span>
    </li>
  );
  return (
    <div className="space-y-4">
      {required.length > 0 ? (
        <div>
          <div className="mb-2 flex items-baseline justify-between gap-2">
            <p className="text-xs font-medium text-muted-foreground">Required skills</p>
            <p className="metric text-xs text-muted-foreground">
              <span className="text-foreground">{gap.requiredVerified}</span>/{gap.requiredTotal} verified
            </p>
          </div>
          <div className="mb-3 flex h-2 gap-0.5 overflow-hidden rounded-full" role="img" aria-label={counts.map(([t, n]) => `${n} ${TIER_WORD[t]}`).join(", ")}>
            {counts.map(([t, n]) => (
              <div key={t} className={cn("h-full", t === "missing" ? "bg-border" : DOT[t])} style={{ width: `${(n / required.length) * 100}%` }} />
            ))}
          </div>
          <ul className="flex flex-wrap gap-1.5">{required.map(chip)}</ul>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">This drive lists no required skills.</p>
      )}
      {preferred.length > 0 && (
        <div>
          <p className="mb-2 text-xs font-medium text-muted-foreground">Good to have</p>
          <ul className="flex flex-wrap gap-1.5">{preferred.map(chip)}</ul>
        </div>
      )}
      {gap.nextStep && (
        <Button asChild size="sm" variant="outline">
          <Link href={HREF[gap.nextStep.action]}>
            {NEXT_STEP_TEXT[gap.nextStep.action](gap.nextStep.skill)}
            <ArrowRight aria-hidden />
          </Link>
        </Button>
      )}
    </div>
  );
}
