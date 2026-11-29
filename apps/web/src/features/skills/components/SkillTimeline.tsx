"use client";
import { fmtDate } from "../schemas/types";
import { useSkillHistory } from "../hooks/useSkillsHub";

/** The history of one skill, oldest first, as dated lines. */
export function SkillTimeline({ skill }: { skill: string }) {
  const q = useSkillHistory(skill);
  const events = q.data?.events ?? [];
  return (
    <section className="mt-5" aria-label="History">
      <h4 className="text-sm font-semibold">History</h4>
      {q.isLoading ? (
        <p className="mt-2 text-sm text-muted-foreground">Loading...</p>
      ) : events.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">Nothing has happened to this skill yet.</p>
      ) : (
        <ol className="mt-2 space-y-2 border-l pl-4 text-sm">
          {events.map((e, i) => (
            <li key={i} className="relative">
              <i aria-hidden className="absolute -left-[1.3rem] top-1.5 size-2 rounded-full bg-muted-foreground/60" />
              <span className="metric block text-xs text-muted-foreground">{fmtDate(e.at)}</span>
              {e.label}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
