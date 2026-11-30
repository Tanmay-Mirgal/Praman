import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";

type Bucket = "auto_shortlisted" | "borderline" | "below_threshold" | string;

const BAR: Record<string, string> = { auto_shortlisted: "bg-verified", borderline: "bg-progress" };

/** A match percentage: big mono number, thin bar, and the bucket as a word so colour is never the only cue. */
export function MatchMeter({ score, bucket, label, className }: { score: number; bucket: Bucket; label: string; className?: string }) {
  const pct = Math.max(0, Math.min(100, Math.round(score)));
  return (
    <div className={cn("w-36 shrink-0", className)}>
      <div className="flex items-baseline justify-between gap-2">
        <span className="metric text-2xl font-medium leading-none tracking-tight">
          {pct}
          <span className="text-sm text-muted-foreground">%</span>
        </span>
        <span className="text-xs text-muted-foreground">{label}</span>
      </div>
      <Progress value={pct} aria-label={`${pct}% match, ${label}`} className="mt-2 h-1.5" indicatorClassName={BAR[bucket] ?? "bg-unverified"} />
    </div>
  );
}
