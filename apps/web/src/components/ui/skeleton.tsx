import * as React from "react";
import { cn } from "@/lib/utils";

export const Skeleton = ({ className, ...p }: React.HTMLAttributes<HTMLDivElement>) => <div aria-hidden className={cn("animate-pulse rounded-lg bg-secondary", className)} {...p} />;
