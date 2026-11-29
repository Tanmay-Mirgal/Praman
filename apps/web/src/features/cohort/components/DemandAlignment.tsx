import { EmptyState } from "@/components/shared/EmptyState";
import type { Demand } from "../schemas/types";

const ARROW = { up: "Rising", down: "Falling", flat: "Steady" } as const;

/** Skills recruiters ask for (from this college's published drives) next to the share of students who can prove them. */
export function DemandAlignment({ data }: { data: Demand }) {
  if (data.skills.length === 0) return <EmptyState compact title="No drives published yet" description="Industry demand is read from the drives you publish." action={{ label: "Create a drive", href: "/officer/drives/new" }} />;
  return (
    <div className="space-y-3">
      <ul className="divide-y rounded-lg border">
        {data.skills.map((s) => (
          <li key={s.skill} className="space-y-1.5 px-3 py-2.5 text-sm">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="font-medium">
                <span className="metric mr-2 text-muted-foreground">{s.demandRank}.</span>
                {s.skill}
              </span>
              <span className="text-xs text-muted-foreground">
                {s.drives} of {data.drives} drives
                {data.trend.points > 1 ? ` · ${ARROW[s.trend.direction]}${s.trend.direction !== "flat" ? ` (${s.trend.delta > 0 ? "+" : ""}${s.trend.delta} pts)` : ""}` : ""}
              </span>
            </div>
            <Bar label="Employers asking" pct={s.demandPct} tone="bg-primary" />
            <Bar label="Students verified" pct={s.verifiedPct} tone="bg-verified" />
            {s.gap !== null && s.gap > 0 && <p className="text-xs text-attention-fg">Gap: employers ask {s.gap} points more than your students can prove.</p>}
          </li>
        ))}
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
      <span className="w-28 shrink-0 text-muted-foreground">{label}</span>
      <div className="h-2 flex-1 overflow-hidden rounded-full bg-secondary" role="img" aria-label={`${label}: ${pct === null ? "no data" : `${pct}%`}`}>
        <div className={`h-full ${tone}`} style={{ width: `${pct ?? 0}%` }} />
      </div>
      <span className="metric w-10 shrink-0 text-right">{pct === null ? "-" : `${pct}%`}</span>
    </div>
  );
}
