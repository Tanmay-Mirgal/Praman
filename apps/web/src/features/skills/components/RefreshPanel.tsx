import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { fmtDate, type RefreshItem } from "../schemas/types";

/** Proofs that have lapsed or lapse within 30 days, each with the quickest way to renew it. Renders nothing when all proofs are current. */
export function RefreshPanel({ items, onBundle, onSkillTest }: { items: RefreshItem[]; onBundle: (id: string) => void; onSkillTest: (skill: string) => void }) {
  if (!items.length) return null;
  return (
    <Card role="region" aria-label="Proofs to refresh">
      <CardContent className="space-y-3 py-5">
        <div>
          <h2 className="font-semibold">Refresh your proofs</h2>
          <p className="text-sm text-muted-foreground">Proofs last a year. Expired skills count as claimed in drive matching until you pass a test again.</p>
        </div>
        <ul className="divide-y rounded-lg border text-sm">
          {items.map((i) => (
            <li key={i.skill} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
              <span>
                <span className="font-medium">{i.skill}</span>
                <span className="ml-2 text-muted-foreground">{i.state === "expired" ? `expired ${fmtDate(i.expiresAt)}` : `expires ${fmtDate(i.expiresAt)}`}</span>
              </span>
              <Button size="sm" variant="outline" onClick={() => (i.route.kind === "bundle" ? onBundle(i.route.id) : onSkillTest(i.skill))}>
                {i.route.kind === "bundle" ? "Retake stack assessment" : "Retake skill test"}
              </Button>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
