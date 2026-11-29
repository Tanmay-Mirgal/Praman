"use client";
import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";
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
          <div role="tablist" aria-label="Filter skills by tier" className="flex flex-wrap gap-1">
            {tabs.map(([id, label, n]) => (
              <Button key={id} role="tab" aria-selected={filter === id} size="sm" variant={filter === id ? "secondary" : "ghost"} onClick={() => setFilter(id)} className={cn(filter === id && "font-semibold")}>
                {label} <span className="metric ml-1 text-muted-foreground">{n}</span>
              </Button>
            ))}
          </div>
          <label className="relative block w-full sm:w-56">
            <span className="sr-only">Search skills</span>
            <Search aria-hidden className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search skills" className="pl-8" />
          </label>
        </div>
        {shown.length ? (
          <ul className="divide-y rounded-lg border">
            {shown.map((s) => (
              <li key={s.name}>
                <button type="button" onClick={() => onOpen(s)} className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left hover:bg-secondary/60 focus-visible:bg-secondary/60 focus-visible:outline-none">
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{s.name}</span>
                    <span className="block text-xs text-muted-foreground">{s.proof?.state === "expired" ? `Expired ${fmtDate(s.proof.expiresAt)}` : s.proof?.state === "expiring" ? `Expires ${fmtDate(s.proof.expiresAt)}` : s.evidences.length ? `${s.evidences.length} ${s.evidences.length === 1 ? "proof" : "proofs"}` : "No proof yet"}</span>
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
