"use client";
import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { EmptyState } from "@/components/shared/EmptyState";
import { cn } from "@/lib/utils";
import { fmtDate, TIER_LABEL, TIER_ORDER, type Tier, type TieredSkill } from "../schemas/types";
import { TierBadge } from "./TierBadge";

type Filter = "all" | Tier;

/** Every skill on the profile, filterable by tier and searchable. A row opens its proof drawer. */
export function SkillInventory({ skills, onOpen }: { skills: TieredSkill[]; onOpen: (s: TieredSkill) => void }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");
  const counts = useMemo(() => Object.fromEntries(TIER_ORDER.map((t) => [t, skills.filter((s) => s.tier === t).length])) as Record<Tier, number>, [skills]);
  const shown = useMemo(
    () => skills.filter((s) => (filter === "all" || s.tier === filter) && s.name.toLowerCase().includes(q.trim().toLowerCase())).sort((a, b) => TIER_ORDER.indexOf(a.tier) - TIER_ORDER.indexOf(b.tier) || a.name.localeCompare(b.name)),
    [skills, filter, q],
  );
  const tabs: Array<[Filter, string, number]> = [["all", "All", skills.length], ...TIER_ORDER.map((t): [Filter, string, number] => [t, TIER_LABEL[t], counts[t]])];

  if (!skills.length) {
    return <EmptyState title="No skills on your profile yet" description="Add the skills you know and they appear here, ready to be verified." action={{ label: "Add skills", href: "/profile" }} />;
  }
  return (
    <Card>
      <CardContent className="space-y-3 py-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Tabs value={filter} onValueChange={(v) => setFilter(v as Filter)}>
            <TabsList aria-label="Filter skills by tier" className="gap-4 border-b-0">
              {tabs.map(([id, label, n]) => (
                <TabsTrigger key={id} value={id} className="border-b-0 data-[active]:text-foreground">
                  {label} <span className="metric ml-1.5 rounded-full bg-secondary px-1.5 py-0.5 text-[10px] text-muted-foreground">{n}</span>
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
          <label className="relative block w-full sm:w-56">
            <span className="sr-only">Search skills</span>
            <Search aria-hidden className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search skills" className="pl-8" />
          </label>
        </div>
        {shown.length ? (
          <ul className="divide-y overflow-hidden rounded-xl border bg-card">
            {shown.map((s) => (
              <li key={s.name}>
                <button type="button" onClick={() => onOpen(s)} className={cn("flex w-full items-center justify-between gap-3 border-l-2 px-3.5 py-3 text-left transition-colors hover:bg-surface focus-visible:bg-surface focus-visible:outline-none", s.proof?.state === "expired" ? "border-l-expired" : s.tier === "verified" ? "border-l-verified" : s.tier === "project_backed" ? "border-l-project" : "border-l-transparent")}>
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{s.name}</span>
                    <span className="metric block text-xs text-muted-foreground">{s.proof?.state === "expired" ? `Expired ${fmtDate(s.proof.expiresAt)}` : s.proof?.state === "expiring" ? `Expires ${fmtDate(s.proof.expiresAt)}` : s.evidences.length ? `${s.evidences.length} ${s.evidences.length === 1 ? "proof" : "proofs"}` : "No proof yet"}</span>
                  </span>
                  <TierBadge tier={s.tier} state={s.proof?.state} />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState compact title={q ? `No skill matches "${q}"` : `No ${filter === "all" ? "" : TIER_LABEL[filter as Tier].toLowerCase() + " "}skills yet`} />
        )}
      </CardContent>
    </Card>
  );
}
