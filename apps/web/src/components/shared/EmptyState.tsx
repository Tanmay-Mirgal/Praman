import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface EmptyAction {
  label: string;
  href?: string;
  onClick?: () => void;
}

/** The one empty state: an icon, what this space is for, and a direct next step. Never an apology. */
export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  secondary,
  compact,
  className,
}: {
  icon?: LucideIcon;
  title: string;
  description?: string;
  action?: EmptyAction;
  secondary?: EmptyAction;
  compact?: boolean;
  className?: string;
}) {
  const btn = (a: EmptyAction, variant: "default" | "outline") =>
    a.href ? (
      <Button asChild variant={variant} size="sm">
        <Link href={a.href}>{a.label}</Link>
      </Button>
    ) : (
      <Button variant={variant} size="sm" onClick={a.onClick}>
        {a.label}
      </Button>
    );
  return (
    <div className={cn("flex flex-col items-center rounded-xl border border-dashed bg-card/60 text-center", compact ? "gap-2 px-4 py-5" : "gap-3 px-6 py-9", className)}>
      {Icon && (
        <span aria-hidden className="flex size-10 items-center justify-center rounded-full bg-secondary text-muted-foreground">
          <Icon className="size-5" />
        </span>
      )}
      <div className="max-w-sm">
        <p className="text-sm font-semibold">{title}</p>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      {(action || secondary) && (
        <div className="mt-1 flex flex-wrap justify-center gap-2">
          {/* Compact empty states sit inside cards next to the page's one primary action, so theirs is quieter. */}
          {action && btn(action, compact ? "outline" : "default")}
          {secondary && btn(secondary, "outline")}
        </div>
      )}
    </div>
  );
}
