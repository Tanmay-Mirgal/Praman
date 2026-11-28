"use client";
import type { ReactNode } from "react";
import { AppShell } from "@/components/AppShell";

export default function RecruiterLayout({ children }: { children: ReactNode }) {
  return <AppShell role="recruiter">{children}</AppShell>;
}
