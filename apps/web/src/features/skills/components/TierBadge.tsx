import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { TIER_LABEL, type Tier } from "../schemas/types";

const DOT: Record<Tier, string> = { claimed: "bg-muted-foreground/50", project_backed: "bg-progress", verified: "bg-verified" };

/** A tier is always a dot and a word. Claimed is deliberately neutral: it is where every skill starts, not a warning. */
export function TierBadge({ tier, className }: { tier: Tier; className?: string }) {
  return (
    <Badge variant={tier === "verified" ? "verified" : tier === "project_backed" ? "progress" : "neutral"} className={cn("metric", className)}>
      <i aria-hidden className={cn("size-1.5 rounded-full", DOT[tier])} />
      {TIER_LABEL[tier]}
    </Badge>
  );
}
