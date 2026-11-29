"use client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent } from "@/components/ui/dialog";
import { useAssessmentRun } from "@/features/skills/hooks/useAssessmentRun";
import { AssessmentResultView } from "@/features/skills/components/AssessmentResultView";
import { AssessmentRunner, enterFullscreen } from "@/features/skills/components/AssessmentRunner";
import { useState } from "react";
import type { StudentDriveRow } from "../schemas/types";

/** Explains the 10-minute qualifier for one drive, runs it, and says whether the drive is now open. The server picks the skills. */
export function QualifierDialog({ drive, onClose, onUnlocked }: { drive: StudentDriveRow | null; onClose: () => void; onUnlocked: () => void }) {
  const { run, prepare, start, finish, ended, fail, reset } = useAssessmentRun();
  const [fsRefused, setFsRefused] = useState(false);
  const close = () => {
    reset();
    onClose();
  };
  if (run.phase === "running") return <AssessmentRunner t={run.started} onResult={(r) => { finish(r); if (r.unlocked) onUnlocked(); }} onEnded={ended} onError={fail} />;
  const q = drive?.qualifier;
  return (
    <Dialog open={drive !== null} onOpenChange={(o) => !o && close()}>
      <DialogContent title={drive ? `Unlock ${drive.company}` : "Qualifier"} description="A short test on the skills this drive needs.">
        {drive && q && (
          <div className="space-y-3 text-sm">
            {run.phase === "idle" && (
              <>
                <p>
                  To apply you need <b>{q.skills.join(" and ")}</b> verified. This {q.minutes}-minute test has {q.questions} questions. Passing verifies {q.skills.length === 1 ? "that skill" : "both skills"} for good and opens the drive straight away.
                </p>
                <p className="text-muted-foreground">It runs in full screen. Leaving full screen or switching tab ends the attempt.</p>
                <div className="flex justify-end gap-2">
                  <DialogClose render={<Button variant="outline" />}>Not now</DialogClose>
                  <Button onClick={() => void prepare({ kind: "qualifier", driveId: drive.id })}>Prepare my qualifier</Button>
                </div>
              </>
            )}
            {run.phase === "preparing" && <p role="status">Writing and checking your questions. About 20 to 40 seconds.</p>}
            {run.phase === "ready" && (
              <>
                <p>Your qualifier is ready: {run.paper.questions} questions, {run.paper.minutes} minutes.</p>
                {fsRefused && <p className="text-destructive">Your browser did not allow full screen. Allow it and try again.</p>}
                <div className="flex justify-end gap-2">
                  <Button variant="outline" onClick={close}>Not now</Button>
                  <Button onClick={async () => { setFsRefused(false); if (await enterFullscreen()) void start(run.paper.id); else setFsRefused(true); }}>Start now</Button>
                </div>
              </>
            )}
            {run.phase === "result" && (
              <AssessmentResultView r={run.result} onClose={close} />
            )}
            {run.phase === "ended" && (<><p>The test ended because you left full screen or switched tab. Nothing was verified.</p><div className="flex justify-end"><Button onClick={close}>OK</Button></div></>)}
            {run.phase === "error" && (<><p role="alert" className="text-destructive">{run.message}</p><div className="flex justify-end"><Button onClick={close}>OK</Button></div></>)}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
