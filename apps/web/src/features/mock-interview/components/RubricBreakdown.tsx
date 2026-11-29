import { Bar, toneFor } from "./bits";

export interface RubricRowView { key: string; label: string; score: number | null; summary: string }

/** The four rubric rows of the interview report. A row with no evidence says so instead of showing a number. */
export function RubricBreakdown({ rows }: { rows: RubricRowView[] }) {
  return (
    <ul className="grid gap-3 sm:grid-cols-2" aria-label="Interview rubric">
      {rows.map((r) => (
        <li key={r.key} className="rounded-lg border border-line p-3">
          <div className="flex items-baseline justify-between gap-2">
            <p className="text-sm font-medium">{r.label}</p>
            <p className="font-mono text-sm tabular-nums">{r.score === null ? "No score" : `${Math.round(r.score)}%`}</p>
          </div>
          {r.score !== null && <Bar value={r.score} tone={toneFor(r.score)} className="mt-1.5" />}
          <p className="mt-1.5 text-xs text-claim">{r.summary}</p>
        </li>
      ))}
    </ul>
  );
}
