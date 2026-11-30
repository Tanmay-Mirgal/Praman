import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { MatchMeter } from "@/components/shared/MatchMeter";
import { fmtDay } from "@/components/wizard";
import { BUCKET_LABEL, type CompanyFit } from "../schemas/types";
import { GapBreakdown } from "./GapBreakdown";

/** One company: how well you fit its best open drive, why, and what to do next. The score is the same one My Drives shows. */
export function CompanyFitCard({ c, rank }: { c: CompanyFit; rank: number }) {
  return (
    <Card className="overflow-hidden transition-colors hover:border-foreground/25">
      <div className="grid md:grid-cols-[auto_1fr]">
        <div className="flex items-center gap-4 border-b bg-surface px-5 py-4 md:w-44 md:flex-col md:items-start md:justify-between md:border-b-0 md:border-r">
          <span className="metric text-4xl font-medium leading-none tracking-tighter text-muted-foreground/60">{String(rank).padStart(2, "0")}</span>
          <MatchMeter score={c.score} bucket={c.bucket} label={BUCKET_LABEL[c.bucket]} className="ml-auto w-32 md:ml-0 md:w-full" />
        </div>
        <div className="space-y-4 p-5 text-sm">
          <div>
            <h3 className="text-lg font-semibold leading-tight tracking-tight">
              {c.company} <span className="font-normal text-muted-foreground">· {c.roleTitle}</span>
            </h3>
            <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground">
              <span>
                Apply by <b className="text-foreground">{fmtDay(c.deadline)}</b>
              </span>
              {c.ctcLpa ? <span className="metric">{c.ctcLpa} LPA</span> : null}
              {c.otherDrives > 0 ? <span>{c.otherDrives} more {c.otherDrives === 1 ? "drive" : "drives"} here</span> : null}
            </p>
          </div>
          {c.academics === "not_met" && (
            <p className="rounded-lg bg-attention-soft px-3 py-2 text-attention-fg">An academic requirement is not met. You can appeal on My Drives.</p>
          )}
          <GapBreakdown skills={c.skills} gap={c.gap} />
          <div className="flex flex-wrap items-center gap-2 border-t pt-4">
            {c.application ? (
              <Badge variant="progress">You applied</Badge>
            ) : (
              <Button asChild size="sm">
                <Link href="/student/drives">{c.tab === "ready" ? "Apply on My Drives" : "See it on My Drives"}</Link>
              </Button>
            )}
          </div>
        </div>
      </div>
    </Card>
  );
}
