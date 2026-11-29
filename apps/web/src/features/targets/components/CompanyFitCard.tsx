import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { fmtDay } from "@/components/wizard";
import { BUCKET_LABEL, type CompanyFit } from "../schemas/types";
import { GapBreakdown } from "./GapBreakdown";

/** One company: how well you fit its best open drive, why, and what to do next. The score is the same one My Drives shows. */
export function CompanyFitCard({ c, rank }: { c: CompanyFit; rank: number }) {
  return (
    <Card>
      <CardContent className="space-y-3 py-4 text-sm">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold">
              <span className="metric mr-2 text-muted-foreground">{rank}.</span>
              {c.company} <span className="font-normal text-muted-foreground">· {c.roleTitle}</span>
            </h3>
            <p className="text-muted-foreground">
              Apply by <b className="text-foreground">{fmtDay(c.deadline)}</b>
              {c.ctcLpa ? ` · ${c.ctcLpa} LPA` : ""}
              {c.otherDrives > 0 ? ` · ${c.otherDrives} more ${c.otherDrives === 1 ? "drive" : "drives"} here` : ""}
            </p>
          </div>
          <Badge variant={c.bucket === "auto_shortlisted" ? "verified" : c.bucket === "borderline" ? "progress" : "neutral"} className="metric">
            {Math.round(c.score)}% match · {BUCKET_LABEL[c.bucket]}
          </Badge>
        </div>
        {c.academics === "not_met" && <p className="text-muted-foreground">An academic requirement is not met. You can appeal on My Drives.</p>}
        <GapBreakdown skills={c.skills} gap={c.gap} />
        <div className="flex flex-wrap items-center gap-2">
          {c.application ? (
            <Badge variant="progress">You applied</Badge>
          ) : (
            <Button asChild size="sm">
              <Link href="/student/drives">{c.tab === "ready" ? "Apply on My Drives" : "See it on My Drives"}</Link>
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
