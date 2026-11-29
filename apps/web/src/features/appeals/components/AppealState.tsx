"use client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useWithdrawAppeal } from "../hooks/useAppeals";
import type { Appealable, DriveAppeal } from "../schemas/types";

/** On a drive card: where the student's appeal stands, or the button to file one for a failed academic rule. */
export function AppealState({ appeal, appealable, onAppeal }: { appeal: DriveAppeal | null; appealable: Appealable[]; onAppeal: () => void }) {
  const withdraw = useWithdrawAppeal();
  if (appeal) {
    return (
      <div className="flex flex-wrap items-center gap-2" role="status">
        <Badge variant={appeal.status === "accepted" ? "verified" : appeal.status === "rejected" ? "blocked" : "progress"}>
          {appeal.status === "pending" ? "Appeal sent" : appeal.status === "accepted" ? "Appeal accepted" : "Appeal not accepted"}
        </Badge>
        {appeal.decisionNote && <span className="text-muted-foreground">Officer: {appeal.decisionNote}</span>}
        {appeal.status === "pending" && <Button size="sm" variant="ghost" disabled={withdraw.isPending} onClick={() => withdraw.mutate(appeal.id)}>Withdraw</Button>}
      </div>
    );
  }
  if (!appealable.length) return null;
  return (
    <div className="space-y-1.5 rounded-lg bg-secondary p-2.5">
      {appealable.map((r) => <p key={r.ruleId} className="text-muted-foreground">{r.message}</p>)}
      <Button size="sm" variant="outline" onClick={onAppeal}>Appeal to your placement officer</Button>
    </div>
  );
}
