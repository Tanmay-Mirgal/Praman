"use client";
import type { ReactNode } from "react";
import { AppShell } from "@/components/shared/AppShell";

export default function OfficerLayout({ children }: { children: ReactNode }) {
  return <AppShell role="officer">{children}</AppShell>;
}
