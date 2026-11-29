"use client";
import * as React from "react";
import { Avatar as AvatarPrimitive } from "@base-ui/react/avatar";
import { cn } from "@/lib/utils";

export function Avatar({ name, className }: { name: string; className?: string }) {
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");
  return (
    <AvatarPrimitive.Root className={cn("inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-sidebar-accent text-xs font-semibold text-sidebar-foreground", className)}>
      <AvatarPrimitive.Fallback>{initials || "?"}</AvatarPrimitive.Fallback>
    </AvatarPrimitive.Root>
  );
}
