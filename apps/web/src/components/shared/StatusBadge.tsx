import type { ComponentProps } from "react";
import type { SkillStatus } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

type Variant = NonNullable<ComponentProps<typeof Badge>["variant"]>;
/** The proof states shown across the product. `project_backed` and `expired` come from the tier model, not from skillStatus(). */
export type ProofState = SkillStatus | "project_backed" | "expired";

export const STATUS_VARIANT: Record<SkillStatus, Variant> = { self_declared: "unverified", evidence_linked: "progress", verified: "verified" };
export const STATUS_TEXT: Record<SkillStatus, string> = { self_declared: "Unverified", evidence_linked: "In progress", verified: "Verified" };
/** Dot colour per status. Status always shows a dot and a word, never colour alone. */
export const STATUS_DOT: Record<SkillStatus, string> = { self_declared: "bg-unverified", evidence_linked: "bg-progress", verified: "bg-verified" };

const VARIANT: Record<ProofState, Variant> = { ...STATUS_VARIANT, project_backed: "project", expired: "expired" };
const TEXT: Record<ProofState, string> = { ...STATUS_TEXT, project_backed: "Project-backed", expired: "Expired" };
const DOT: Record<ProofState, string> = { ...STATUS_DOT, project_backed: "bg-project", expired: "bg-expired" };

export function StatusBadge({ status, label, className }: { status: ProofState; label?: string; className?: string }) {
  return (
    <Badge variant={VARIANT[status]} className={cn("metric", className)}>
      <i aria-hidden className={cn("size-1.5 rounded-full", DOT[status])} />
      {label ?? TEXT[status]}
    </Badge>
  );
}
