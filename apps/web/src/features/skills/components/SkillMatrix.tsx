"use client";
import Link from "next/link";
import { useState } from "react";
import { Layers } from "lucide-react";
import type { ProfileView, SkillStatus, SkillView } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/shared/EmptyState";
import { STATUS_DOT, STATUS_TEXT } from "@/components/shared/StatusBadge";
import { editStep } from "@/features/profile/hooks";
import { cn } from "@/lib/utils";
import { SkillProofSheet } from "./SkillProofSheet";

const GROUPS: Array<[SkillView["category"], string]> = [
  ["language", "Languages"],
  ["framework", "Frameworks"],
  ["database", "Databases"],
  ["tool", "Tools"],
  ["concept", "Concepts"],
];
type Filter = "all" | SkillStatus;
const FILTERS: Array<[Filter, string]> = [
  ["all", "All"],
  ["verified", "Verified"],
  ["evidence_linked", "In progress"],
  ["self_declared", "Unverified"],
];

/** The full skill matrix: every skill grouped by category, filterable by status, each opening its proof. */
export function SkillMatrix({ skills }: { skills: ProfileView["skills"] }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [openName, setOpenName] = useState<string | null>(null);
  const count = (f: Filter) => (f === "all" ? skills.length : skills.filter((s) => s.status === f).length);

  if (skills.length === 0) {
    return <EmptyState icon={Layers} title="No skills on your profile yet" description="List the languages, frameworks and tools you know. Each one starts Unverified and earns proof from tests and projects." action={{ label: "Add skills", href: editStep(3) }} />;
  }
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter by status">
          {FILTERS.map(([f, label]) => (
            <Button key={f} size="sm" variant={filter === f ? "default" : "outline"} aria-pressed={filter === f} onClick={() => setFilter(f)}>
              {label} <span className="metric opacity-70">{count(f)}</span>
            </Button>
          ))}
        </div>
        <Button asChild variant="link" size="sm">
          <Link href={editStep(3)}>Edit skills</Link>
        </Button>
      </div>

      {GROUPS.map(([key, label]) => {
        const all = skills.filter((s) => s.category === key);
        const items = all.filter((s) => filter === "all" || s.status === filter);
        if (!items.length) return null;
        return (
          <section key={key}>
            <h3 className="mb-2 flex items-baseline gap-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
              {label}
              <span className="metric normal-case tracking-normal">
                {all.filter((s) => s.status === "verified").length}/{all.length} verified
              </span>
            </h3>
            <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {items.map((s) => (
                <li key={s.name}>
                  <button
                    type="button"
                    onClick={() => setOpenName(s.name)}
                    className={cn("flex w-full items-center gap-2.5 rounded-lg border bg-card px-3 py-2 text-left text-sm transition-colors hover:bg-accent")}
                  >
                    <i aria-hidden className={cn("size-2 shrink-0 rounded-full", STATUS_DOT[s.status])} />
                    <span className="min-w-0 flex-1 truncate font-medium">{s.name}</span>
                    <span className="metric text-xs text-muted-foreground">{STATUS_TEXT[s.status]}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      <SkillProofSheet skill={skills.find((s) => s.name === openName) ?? null} onClose={() => setOpenName(null)} />
    </div>
  );
}
