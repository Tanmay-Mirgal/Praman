"use client";
import * as React from "react";
import { Progress as ProgressPrimitive } from "@base-ui/react/progress";
import { cn } from "@/lib/utils";

export function Progress({ value, className, indicatorClassName, ...props }: { value: number; className?: string; indicatorClassName?: string; "aria-label"?: string }) {
  return (
    <ProgressPrimitive.Root value={value} {...props}>
      <ProgressPrimitive.Track className={cn("h-2 w-full overflow-hidden rounded-full bg-secondary", className)}>
        <ProgressPrimitive.Indicator className={cn("h-full rounded-full bg-verified transition-[width]", indicatorClassName)} />
      </ProgressPrimitive.Track>
    </ProgressPrimitive.Root>
  );
}
