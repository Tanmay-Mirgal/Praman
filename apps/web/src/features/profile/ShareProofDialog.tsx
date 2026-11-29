"use client";
import { useState } from "react";
import { Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { useRevokeShare, useShareProof } from "./hooks";

/** Choose which verified skills a proof link shows, and turn off every link made so far. */
export function ShareProofDialog({ skills }: { skills: string[] }) {
  const [picked, setPicked] = useState<Set<string> | null>(null); // null = all
  const share = useShareProof();
  const revoke = useRevokeShare();
  const chosen = picked ?? new Set(skills);
  const toggle = (n: string) => {
    const next = new Set(chosen);
    if (next.has(n)) next.delete(n);
    else next.add(n);
    setPicked(next);
  };
  return (
    <Dialog>
      <DialogTrigger render={<Button variant="outline" />}>
        <Settings2 aria-hidden />
        Share options
      </DialogTrigger>
      <DialogContent title="Share your proof" description="Anyone with the link sees only the verified skills you tick, and the proof behind them. Links last 30 days.">
        <div className="space-y-4 text-sm">
          {skills.length === 0 ? (
            <p className="text-muted-foreground">You have no verified skills to share yet.</p>
          ) : (
            <fieldset className="space-y-1.5">
              <legend className="mb-1 font-medium">Skills to show</legend>
              {skills.map((n) => (
                <label key={n} className="flex items-center gap-2">
                  <input type="checkbox" checked={chosen.has(n)} onChange={() => toggle(n)} />
                  {n}
                </label>
              ))}
            </fieldset>
          )}
          <div className="flex flex-wrap gap-2">
            <Button disabled={share.isPending || skills.length === 0 || chosen.size === 0} onClick={() => share.mutate(chosen.size === skills.length ? undefined : [...chosen])}>
              Copy link for these skills
            </Button>
          </div>
          <div className="space-y-1.5 rounded-lg bg-secondary p-3">
            <p className="font-medium">Turn off links</p>
            <p className="text-muted-foreground">Every link you made until now stops working. You can make a new one any time.</p>
            <Button variant="outline" size="sm" disabled={revoke.isPending} onClick={() => revoke.mutate()}>Turn off all links</Button>
          </div>
          <div className="flex justify-end">
            <DialogClose render={<Button variant="ghost" />}>Close</DialogClose>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
