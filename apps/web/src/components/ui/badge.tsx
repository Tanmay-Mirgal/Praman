import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

export const badgeVariants = cva("inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium", {
  variants: {
    variant: {
      neutral: "bg-secondary text-muted-foreground",
      primary: "bg-primary-soft text-primary",
      verified: "bg-verified-soft text-verified-fg",
      progress: "bg-progress-soft text-progress-fg",
      unverified: "bg-unverified-soft text-unverified-fg",
      attention: "bg-attention-soft text-attention-fg",
      blocked: "bg-blocked-soft text-blocked-fg",
      project: "bg-project-soft text-project-fg",
      expired: "bg-expired-soft text-expired-fg",
    },
  },
  defaultVariants: { variant: "neutral" },
});

export function Badge({ className, variant, ...props }: React.HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
