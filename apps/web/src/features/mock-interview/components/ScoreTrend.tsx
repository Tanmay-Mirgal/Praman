import { fmtDate } from "@/lib/utils";

export interface TrendPoint { id: string; at: string; overall: number | null; aptitude: number | null; coding: number | null; interview: number | null }

const SERIES = [
  { key: "overall", label: "Overall", cls: "text-progress", width: 2.5 },
  { key: "aptitude", label: "Aptitude", cls: "text-verified", width: 1.5 },
  { key: "coding", label: "Coding", cls: "text-attention", width: 1.5 },
  { key: "interview", label: "Interview", cls: "text-foreground", width: 1.5 },
] as const;

/** Real attempt scores only: needs two finished attempts, and every number is also available as a table. */
export function ScoreTrend({ points }: { points: TrendPoint[] }) {
  if (points.length < 2) return <p className="rounded-lg border border-dashed border-border p-4 text-center text-sm text-muted-foreground">A trend appears after your second finished interview.</p>;
  const w = 560;
  const h = 180;
  const padX = 28;
  const padY = 16;
  const x = (i: number) => padX + (i * (w - padX * 2)) / (points.length - 1);
  const y = (v: number) => h - padY - (Math.max(0, Math.min(100, v)) / 100) * (h - padY * 2);
  return (
    <div className="space-y-2">
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full" role="img" aria-labelledby="trend-title trend-desc">
        <title id="trend-title">Score trend across {points.length} interviews</title>
        <desc id="trend-desc">{`Overall score by interview: ${points.map((p) => (p.overall === null ? "none" : Math.round(p.overall))).join(", ")}. A table with every number follows the chart.`}</desc>
        {[0, 50, 100].map((g) => (
          <g key={g}>
            <line x1={padX} x2={w - padX} y1={y(g)} y2={y(g)} stroke="currentColor" className="text-border" strokeWidth="1" />
            <text x={padX - 6} y={y(g) + 3} textAnchor="end" fontSize="9" fill="currentColor" className="text-muted-foreground">{g}</text>
          </g>
        ))}
        {SERIES.map((s) => {
          const pts = points.map((p, i) => ({ i, v: p[s.key] })).filter((p): p is { i: number; v: number } => p.v !== null);
          if (!pts.length) return null;
          return (
            <g key={s.key} className={s.cls}>
              <path d={pts.map((p, k) => `${k ? "L" : "M"}${x(p.i).toFixed(1)},${y(p.v).toFixed(1)}`).join(" ")} fill="none" stroke="currentColor" strokeWidth={s.width} strokeLinejoin="round" />
              {pts.map((p) => <circle key={p.i} cx={x(p.i)} cy={y(p.v)} r={s.key === "overall" ? 3.5 : 2.5} fill="currentColor" />)}
            </g>
          );
        })}
      </svg>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground" aria-label="Chart legend">
        {SERIES.map((s) => <li key={s.key} className="flex items-center gap-1.5"><span className={`h-0.5 w-4 rounded bg-current ${s.cls}`} aria-hidden />{s.label}</li>)}
      </ul>
      <details className="text-xs">
        <summary className="cursor-pointer text-progress">View as a table</summary>
        <table className="mt-2 w-full text-left">
          <thead><tr><th className="pr-3 font-medium">Date</th>{SERIES.map((s) => <th key={s.key} className="pr-3 font-medium">{s.label}</th>)}</tr></thead>
          <tbody>
            {points.map((p) => <tr key={p.id}><td className="pr-3">{fmtDate(p.at)}</td>{SERIES.map((s) => <td key={s.key} className="pr-3 tabular-nums">{p[s.key] === null ? "-" : Math.round(p[s.key] as number)}</td>)}</tr>)}
          </tbody>
        </table>
      </details>
    </div>
  );
}
