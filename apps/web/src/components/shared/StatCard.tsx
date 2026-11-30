import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

const TONE = {
  neutral: "bg-secondary text-muted-foreground",
  verified: "bg-verified-soft text-verified-fg",
  progress: "bg-progress-soft text-progress-fg",
  attention: "bg-attention-soft text-attention-fg",
  blocked: "bg-blocked-soft text-blocked-fg",
};

/** A number worth reading at a glance. Callers decide when a value is worth showing; zero states use EmptyState instead. */
export function StatCard({ label, value, hint, icon: Icon, tone = "neutral", className }: { label: string; value: ReactNode; hint?: string; icon?: LucideIcon; tone?: keyof typeof TONE; className?: string }) {
  return (
    <Card className={cn("p-4", className)}>
      <div className="flex items-start justify-between gap-2">
        <p className="text-sm text-muted-foreground">{label}</p>
        {Icon && (
          <span aria-hidden className={cn("flex size-7 shrink-0 items-center justify-center rounded-md", TONE[tone])}>
            <Icon className="size-3.5" />
          </span>
        )}
      </div>
      <p className="metric mt-2 text-3xl font-medium leading-none tracking-tight">{value}</p>
      {hint && <p className="mt-2 text-xs text-muted-foreground">{hint}</p>}
    </Card>
  );
}
