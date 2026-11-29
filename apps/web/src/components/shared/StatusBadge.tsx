import type { ComponentProps } from "react";
import type { SkillStatus } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

type Variant = NonNullable<ComponentProps<typeof Badge>["variant"]>;

export const STATUS_VARIANT: Record<SkillStatus, Variant> = { self_declared: "unverified", evidence_linked: "progress", verified: "verified" };
export const STATUS_TEXT: Record<SkillStatus, string> = { self_declared: "Unverified", evidence_linked: "In progress", verified: "Verified" };
/** Dot colour per status. Status always shows a dot and a word, never colour alone. */
export const STATUS_DOT: Record<SkillStatus, string> = { self_declared: "bg-unverified", evidence_linked: "bg-progress", verified: "bg-verified" };

export function StatusBadge({ status, className }: { status: SkillStatus; className?: string }) {
  return (
    <Badge variant={STATUS_VARIANT[status]} className={cn("metric", className)}>
      <i aria-hidden className={cn("size-1.5 rounded-full", STATUS_DOT[status])} />
      {STATUS_TEXT[status]}
    </Badge>
  );
}
