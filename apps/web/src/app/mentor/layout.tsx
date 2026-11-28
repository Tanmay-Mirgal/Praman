"use client";
import type { ReactNode } from "react";
import { AppShell } from "@/components/AppShell";

export default function MentorLayout({ children }: { children: ReactNode }) {
  return <AppShell role="mentor">{children}</AppShell>;
}
