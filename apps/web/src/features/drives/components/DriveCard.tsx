import { Badge } from "@/components/ui/badge";
import { MatchMeter } from "@/components/shared/MatchMeter";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { AppealState } from "@/features/appeals/components/AppealState";
import { TierBadge } from "@/features/skills/components/TierBadge";
import { fmtDay } from "@/components/wizard";
import { BUCKET_LABEL, type StudentDriveRow } from "../schemas/types";

const STAGE: Record<string, string> = { applied: "Applied. Waiting for the officer's shortlist", shortlisted: "Shortlisted", interview_scheduled: "Interview scheduled", rejected: "Not selected", withdrawn: "Withdrawn" };

/** One drive: what it needs, how you match, and the one thing you can do next. */
export function DriveCard({ d, applying, onApply, onQualify, onAppeal }: { d: StudentDriveRow; applying: boolean; onApply: () => void; onQualify: () => void; onAppeal: () => void }) {
  const open = d.open;
  return (
    <Card className="transition-colors hover:border-foreground/25">
      <CardContent className="space-y-4 py-5 text-sm">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="text-lg font-semibold leading-tight tracking-tight">{d.company} <span className="font-normal text-muted-foreground">· {d.roleTitle}</span></h3>
            <p className="text-muted-foreground">
              Apply by <b className="text-foreground">{fmtDay(d.deadline)}</b>{!open && " (closed)"}
              {d.ctcLpa ? <span className="metric"> · {d.ctcLpa} LPA</span> : null}
            </p>
          </div>
          <MatchMeter score={d.match.score} bucket={d.match.bucket} label={BUCKET_LABEL[d.match.bucket]} />
        </div>
        {d.match.mustHave.length > 0 && (
          <div>
            <p className="mb-1 text-xs font-medium text-muted-foreground">Must-have skills</p>
            <ul className="flex flex-wrap gap-1.5">
              {d.match.mustHave.map((m) => (
                <li key={m.skill} className="flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs">
                  {m.skill}
                  {m.tier ? <TierBadge tier={m.tier} className="px-1.5 py-0 text-[10px]" /> : <span className="text-muted-foreground">not on your profile</span>}
                </li>
              ))}
            </ul>
          </div>
        )}
        <ul className="flex flex-wrap gap-1.5" aria-label="Eligibility rules">
          <li>
            <Badge variant={d.match.academics === "met" ? "verified" : d.match.academics === "needs_confirmation" ? "attention" : "blocked"}>
              {d.match.academics === "met" ? "Academics met" : d.match.academics === "needs_confirmation" ? "Academics not yet confirmed" : "Academic rule not met"}
            </Badge>
          </li>
          <li>
            <Badge variant={open ? "neutral" : "unverified"}>{open ? "Open for applications" : "Closed"}</Badge>
          </li>
        </ul>
        {d.match.academics !== "met" && <p className="text-muted-foreground">{d.match.reasons.find((r) => /Academic/.test(r)) ?? ""}</p>}
        {!d.application && <AppealState appeal={d.appeal} appealable={d.appealable} onAppeal={onAppeal} />}
        <div className="flex flex-wrap items-center gap-3 border-t pt-4">
          {d.application ? (
            <Badge variant="progress">{STAGE[d.application.stage] ?? d.application.stage}</Badge>
          ) : d.tab === "ready" ? (
            <Button disabled={!open || applying} onClick={onApply}>{applying ? "Applying..." : "Apply"}</Button>
          ) : d.qualifier ? (
            <Button disabled={!open} onClick={onQualify}>Unlock with {d.qualifier.minutes}-min Qualifier</Button>
          ) : (
            <span className="text-muted-foreground">Verify more of the must-have skills on the Skills page to open this drive.</span>
          )}
          {d.qualifier && d.tab === "ready" && !d.application && <Button variant="outline" size="sm" onClick={onQualify}>Raise your match with a qualifier</Button>}
        </div>
      </CardContent>
    </Card>
  );
}
