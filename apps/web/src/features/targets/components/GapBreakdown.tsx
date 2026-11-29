import Link from "next/link";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { NEXT_STEP_TEXT, TIER_WORD, type FitSkill, type Gap, type GapTier } from "../schemas/types";

const DOT: Record<GapTier, string> = { verified: "bg-verified", project_backed: "bg-progress", claimed: "bg-muted-foreground/50", expired: "bg-destructive", missing: "border border-muted-foreground/60 bg-transparent" };
const HREF = { refresh: "/student/skills", add: "/profile", verify: "/student/skills" } as const;

/** Each required skill with its tier as a dot and a word (never colour alone), then the one next step. */
export function GapBreakdown({ skills, gap }: { skills: FitSkill[]; gap: Gap }) {
  const required = skills.filter((s) => s.kind === "required");
  const preferred = skills.filter((s) => s.kind === "preferred");
  const row = (s: FitSkill) => (
    <li key={s.skill} className="flex items-center gap-2 rounded-md border px-2 py-1 text-xs">
      <i aria-hidden className={cn("size-2 shrink-0 rounded-full", DOT[s.tier])} />
      <span className="font-medium">{s.skill}</span>
      <span className="text-muted-foreground">{TIER_WORD[s.tier]}</span>
    </li>
  );
  return (
    <div className="space-y-3">
      {required.length > 0 ? (
        <div>
          <p className="mb-1.5 text-xs font-medium text-muted-foreground">
            Required skills: {gap.requiredVerified} of {gap.requiredTotal} verified
          </p>
          <ul className="flex flex-wrap gap-1.5">{required.map(row)}</ul>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">This drive lists no required skills.</p>
      )}
      {preferred.length > 0 && (
        <div>
          <p className="mb-1.5 text-xs font-medium text-muted-foreground">Good to have</p>
          <ul className="flex flex-wrap gap-1.5">{preferred.map(row)}</ul>
        </div>
      )}
      {gap.nextStep && (
        <Button asChild size="sm" variant="outline">
          <Link href={HREF[gap.nextStep.action]}>{NEXT_STEP_TEXT[gap.nextStep.action](gap.nextStep.skill)}</Link>
        </Button>
      )}
    </div>
  );
}
