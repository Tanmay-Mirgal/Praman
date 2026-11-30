import { Clock, ListChecks } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import type { Bundle } from "../schemas/types";
import { TierBadge } from "./TierBadge";

/** One stack assessment: which skills it can verify, how long it takes, and a single Start button. */
export function BundleCard({ bundle, highlighted, busy, onStart }: { bundle: Bundle; highlighted: boolean; busy: boolean; onStart: () => void }) {
  const done = bundle.unlocks === 0;
  const verified = bundle.skills.filter((s) => s.tier === "verified").length;
  return (
    <Card className={cn("transition-colors hover:border-foreground/25", highlighted && !done && "border-primary/50 bg-primary-soft/30")}>
      <CardContent className="flex h-full flex-col gap-4">
        <div className="flex items-start justify-between gap-2">
          <h3 className="text-base font-semibold leading-snug">{bundle.title}</h3>
          {highlighted && !done && <span className="metric shrink-0 rounded-full bg-primary px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider text-primary-foreground">Next</span>}
        </div>
        <p className="metric flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <Clock aria-hidden className="size-3.5" /> {bundle.minutes} min
          </span>
          <span className="flex items-center gap-1.5">
            <ListChecks aria-hidden className="size-3.5" /> {bundle.questions} questions
          </span>
        </p>
        <ul className="flex flex-wrap gap-1.5" aria-label={`Skills in ${bundle.title}`}>
          {bundle.skills.map((s) => (
            <li key={s.name} className="flex items-center gap-1.5 rounded-lg border bg-surface px-2 py-1 text-xs font-medium">
              {s.name}
              {s.tier ? <TierBadge tier={s.tier} className="px-1.5 py-0 text-[10px]" /> : <span className="font-normal text-muted-foreground">not listed</span>}
            </li>
          ))}
        </ul>
        <div className="mt-auto flex items-center justify-between gap-3 pt-1">
          <p className="text-xs text-muted-foreground">
            {done ? "Everything here is verified." : (
              <>
                <span className="metric text-foreground">{verified}</span>/<span className="metric">{bundle.skills.length}</span> verified · up to <span className="metric text-foreground">{bundle.unlocks}</span> to unlock
              </>
            )}
          </p>
          <Button variant={highlighted && !done ? "default" : "outline"} size="sm" disabled={busy || done} onClick={onStart}>
            {done ? "Verified" : busy ? "Preparing..." : "Start"}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
