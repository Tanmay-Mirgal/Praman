"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/input";
import { useFileAppeal } from "../hooks/useAppeals";
import { APPEAL_REASON_MAX, APPEAL_REASON_MIN, type Appealable } from "../schemas/types";

/** Ask the officer to make an exception to one failed academic rule for one drive. The student sees the exact rule they are appealing. */
export function AppealDialog({ driveId, company, rules, onClose }: { driveId: string; company: string; rules: Appealable[] | null; onClose: () => void }) {
  const [ruleId, setRuleId] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const file = useFileAppeal(driveId, () => {
    setReason("");
    onClose();
  });
  const chosen = ruleId ?? rules?.[0]?.ruleId ?? "";
  const tooShort = reason.trim().length < APPEAL_REASON_MIN;
  return (
    <Dialog open={rules !== null} onOpenChange={(o) => !o && !file.isPending && onClose()}>
      <DialogContent title={`Appeal for ${company}`} description="Your placement officer decides. An accepted appeal lets you apply to this drive only; skill requirements still apply.">
        {rules && (
          <div className="space-y-3 text-sm">
            <fieldset className="space-y-1.5">
              <legend className="mb-1 font-medium">Rule you are appealing</legend>
              {rules.map((r) => (
                <label key={r.ruleId} className="flex items-start gap-2 rounded-lg border p-2.5">
                  <input type="radio" name="rule" checked={chosen === r.ruleId} onChange={() => setRuleId(r.ruleId)} className="mt-1" />
                  <span>{r.message.replace(/^Not met: /, "")}</span>
                </label>
              ))}
            </fieldset>
            <label className="block">
              <span className="mb-1 block font-medium">Why should an exception be made?</span>
              <Textarea value={reason} rows={5} maxLength={APPEAL_REASON_MAX} onChange={(e) => setReason(e.target.value)} placeholder="For example: my final result was delayed and my confirmed CGPA is out of date." />
              <span className="mt-1 block text-xs text-muted-foreground">{reason.trim().length}/{APPEAL_REASON_MAX}. At least {APPEAL_REASON_MIN} characters. Plain text only.</span>
            </label>
            <div className="flex justify-end gap-2">
              <DialogClose render={<Button variant="ghost" disabled={file.isPending} />}>Cancel</DialogClose>
              <Button disabled={tooShort || !chosen || file.isPending} onClick={() => file.mutate({ ruleId: chosen, reason: reason.trim() })}>{file.isPending ? "Sending..." : "Send appeal"}</Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
