import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import type { Bundle } from "../schemas/types";
import { TierBadge } from "./TierBadge";

/** One stack assessment: which skills it can verify, how long it takes, and a single Start button. */
export function BundleCard({ bundle, highlighted, busy, onStart }: { bundle: Bundle; highlighted: boolean; busy: boolean; onStart: () => void }) {
  const done = bundle.unlocks === 0;
  return (
    <Card className={cn(highlighted && !done && "ring-2 ring-primary/40")}>
      <CardContent className="flex h-full flex-col gap-3 py-4">
        <div>
          <h3 className="font-semibold">{bundle.title}</h3>
          <p className="text-sm text-muted-foreground">
            About {bundle.minutes} minutes, {bundle.questions} questions. {done ? "Everything in this stack is verified." : `Verifies up to ${bundle.unlocks} ${bundle.unlocks === 1 ? "skill" : "skills"}.`}
          </p>
        </div>
        <ul className="flex flex-wrap gap-1.5" aria-label={`Skills in ${bundle.title}`}>
          {bundle.skills.map((s) => (
            <li key={s.name} className="flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs">
              {s.name}
              {s.tier ? <TierBadge tier={s.tier} className="px-1.5 py-0 text-[10px]" /> : <span className="text-muted-foreground">not listed</span>}
            </li>
          ))}
        </ul>
        <Button variant={highlighted && !done ? "default" : "outline"} disabled={busy || done} onClick={onStart} className="mt-auto self-start">
          {done ? "Verified" : busy ? "Preparing..." : "Start assessment"}
        </Button>
      </CardContent>
    </Card>
  );
}
