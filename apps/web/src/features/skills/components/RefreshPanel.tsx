import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { fmtDate, type RefreshItem } from "../schemas/types";

/** Proofs that have lapsed or lapse within 30 days, each with the quickest way to renew it. Renders nothing when all proofs are current. */
export function RefreshPanel({ items, onBundle, onSkillTest }: { items: RefreshItem[]; onBundle: (id: string) => void; onSkillTest: (skill: string) => void }) {
  if (!items.length) return null;
  return (
    <section role="region" aria-label="Proofs to refresh" className="rounded-2xl border bg-surface p-4">
      <div className="flex items-start gap-3">
        <span aria-hidden className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-expired-soft text-expired-fg">
          <RefreshCw className="size-4" />
        </span>
        <div>
          <h2 className="text-sm font-semibold">Refresh your proofs</h2>
          <p className="text-xs text-muted-foreground">Proofs last a year. Expired skills count as claimed in drive matching until you pass a test again.</p>
        </div>
      </div>
      <ul className="mt-3 divide-y rounded-xl border bg-card text-sm">
        {items.map((i) => (
          <li key={i.skill} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
            <span className="flex items-center gap-2">
              <i aria-hidden className={`size-2 rounded-full ${i.state === "expired" ? "bg-expired" : "bg-attention"}`} />
              <span className="font-medium">{i.skill}</span>
              <span className="metric text-xs text-muted-foreground">{i.state === "expired" ? `expired ${fmtDate(i.expiresAt)}` : `expires ${fmtDate(i.expiresAt)}`}</span>
            </span>
            <Button size="sm" variant="outline" onClick={() => (i.route.kind === "bundle" ? onBundle(i.route.id) : onSkillTest(i.skill))}>
              {i.route.kind === "bundle" ? "Retake stack assessment" : "Retake skill test"}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
