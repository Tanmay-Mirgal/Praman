import { ArrowDownRight, ArrowRight, ArrowUpRight } from "lucide-react";
import { EmptyState } from "@/components/shared/EmptyState";
import type { Demand } from "../schemas/types";

const TREND = { up: { word: "Rising", icon: ArrowUpRight }, down: { word: "Falling", icon: ArrowDownRight }, flat: { word: "Steady", icon: ArrowRight } } as const;

/** Skills recruiters ask for (from this college's published drives) next to the share of students who can prove them. */
export function DemandAlignment({ data }: { data: Demand }) {
  if (data.skills.length === 0) return <EmptyState compact title="No drives published yet" description="Industry demand is read from the drives you publish." action={{ label: "Create a drive", href: "/officer/drives/new" }} />;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-4 text-xs text-muted-foreground" aria-hidden="true">
        <span className="flex items-center gap-1.5"><i className="size-2.5 rounded-sm bg-primary" /> Employers asking</span>
        <span className="flex items-center gap-1.5"><i className="size-2.5 rounded-sm bg-verified" /> Students verified</span>
      </div>
      <ul className="grid gap-3 md:grid-cols-2">
        {data.skills.map((s) => {
          const T = TREND[s.trend.direction];
          return (
            <li key={s.skill} className="rounded-xl border bg-card p-4 text-sm">
              <div className="flex items-start justify-between gap-2">
                <p className="font-medium">
                  <span className="metric mr-2 text-muted-foreground">{String(s.demandRank).padStart(2, "0")}</span>
                  {s.skill}
                </p>
                {data.trend.points > 1 && (
                  <span className="metric flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
                    <T.icon aria-hidden className="size-3.5" />
                    {T.word}
                    {s.trend.direction !== "flat" ? ` ${s.trend.delta > 0 ? "+" : ""}${s.trend.delta}` : ""}
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-xs text-muted-foreground">
                <span className="metric">{s.drives}</span> of <span className="metric">{data.drives}</span> drives
              </p>
              <div className="mt-3 space-y-2">
                <Bar label="Employers asking" pct={s.demandPct} tone="bg-primary" />
                <Bar label="Students verified" pct={s.verifiedPct} tone="bg-verified" />
              </div>
              {s.gap !== null && s.gap > 0 && (
                <p className="metric mt-3 inline-block rounded-md bg-attention-soft px-2 py-0.5 text-xs text-attention-fg">Gap {s.gap} pts</p>
              )}
            </li>
          );
        })}
      </ul>
      <p className="text-xs text-muted-foreground">
        {data.source}. {data.trend.points > 1 ? `Trend since ${data.trend.since}.` : "Trend appears after a second weekly reading."}
      </p>
    </div>
  );
}

function Bar({ label, pct, tone }: { label: string; pct: number | null; tone: string }) {
  return (
    <div className="flex items-center gap-2 text-xs">
      <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-secondary" role="img" aria-label={`${label}: ${pct === null ? "no data" : `${pct}%`}`}>
        <div className={`h-full rounded-full ${tone}`} style={{ width: `${pct ?? 0}%` }} />
      </div>
      <span className="metric w-10 shrink-0 text-right font-medium">{pct === null ? "-" : `${pct}%`}</span>
    </div>
  );
}
