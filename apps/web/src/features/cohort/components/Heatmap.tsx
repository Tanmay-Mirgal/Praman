import { EmptyState } from "@/components/shared/EmptyState";
import type { Heatmap as Data } from "../schemas/types";

/** Intensity is a tint only; every cell also prints the number, so nothing depends on colour. */
const tint = (pct: number) => `hsl(var(--verified) / ${Math.max(0.06, pct * 0.0055).toFixed(2)})`;

export function Heatmap({ data }: { data: Data }) {
  if (data.groups.length === 0 || data.skills.length === 0) return <EmptyState compact title="No cohort data yet" description="Publish a drive and have students sign up to see which skills your batch can prove." />;
  const cell = (group: string, skill: string) => data.cells.find((c) => c.group === group && c.skill === skill)!;
  return (
    <div className="space-y-3">
      <div className="overflow-x-auto rounded-xl border bg-card">
        <table className="w-full border-separate border-spacing-1 p-1 text-sm">
          <thead>
            <tr>
              <th scope="col" className="sticky left-0 z-10 bg-card px-2 py-2 text-left text-xs font-medium text-muted-foreground">
                {data.by === "branch" ? "Branch" : "Batch"}
              </th>
              {data.skills.map((s) => (
                <th key={s} scope="col" className="px-2 py-2 text-center text-xs font-medium text-muted-foreground">
                  {s}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.groups.map((g) => (
              <tr key={g}>
                <th scope="row" className="sticky left-0 z-10 whitespace-nowrap bg-card px-2 py-1 text-left font-medium">
                  {g}
                  <span className="metric block text-[11px] font-normal text-muted-foreground">{cell(g, data.skills[0]).students} students</span>
                </th>
                {data.skills.map((s) => {
                  const c = cell(g, s);
                  return c.suppressed ? (
                    <td key={s} className="min-w-[4.5rem] rounded-lg border border-dashed px-2 py-2 text-center text-xs text-muted-foreground" title={`Fewer than ${data.minCell} students, so no percentage is shown`}>
                      <span className="metric">n&lt;{data.minCell}</span>
                    </td>
                  ) : (
                    <td key={s} className="min-w-[4.5rem] rounded-lg px-2 py-2 text-center" style={{ backgroundColor: tint(c.pct ?? 0) }}>
                      <span className="metric block text-base font-medium leading-none">{c.pct}%</span>
                      <span className="metric mt-1 block text-[11px] text-muted-foreground">
                        {c.verified}/{c.students}
                      </span>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground" aria-hidden="true">
        <span>Fewer verified</span>
        <span className="h-2 w-28 rounded-full" style={{ background: "linear-gradient(90deg, hsl(var(--verified) / 0.06), hsl(var(--verified) / 0.55))" }} />
        <span>More verified</span>
        <span className="ml-auto flex items-center gap-1.5">
          <i className="size-3 rounded border border-dashed" /> too few students to show
        </span>
      </div>
    </div>
  );
}
