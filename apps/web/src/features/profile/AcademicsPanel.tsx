import Link from "next/link";
import { GraduationCap } from "lucide-react";
import type { ProfileView } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/shared/EmptyState";
import { fmtDay } from "@/components/wizard";
import { editStep } from "./hooks";

const val = (n: number | null) => (n === null ? "-" : String(n));

export function AcademicsPanel({ academics }: { academics: ProfileView["user"]["academics"] }) {
  const { entered, confirmed } = academics;
  if (entered.cgpa === null && entered.backlogs === null && !confirmed) {
    return <EmptyState icon={GraduationCap} title="No academic details yet" description="Add your CGPA and backlogs. Your placement officer confirms them, and drives use only the confirmed numbers." action={{ label: "Add academics", href: editStep(1) }} />;
  }
  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between">
        <div>
          <CardTitle>Academic confirmation</CardTitle>
          <CardDescription className="mt-1 max-w-lg">Drive eligibility uses only the numbers your placement officer has confirmed, never the ones you entered.</CardDescription>
        </div>
        {confirmed ? <Badge variant="verified">Confirmed {fmtDay(confirmed.at)}</Badge> : <Badge variant="attention">Awaiting officer</Badge>}
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid max-w-md grid-cols-2 gap-3">
          {[
            ["CGPA", confirmed ? confirmed.cgpa : entered.cgpa],
            ["Backlogs", confirmed ? confirmed.backlogs : entered.backlogs],
          ].map(([label, v]) => (
            <div key={label as string} className="rounded-lg bg-secondary p-3">
              <p className="metric text-2xl font-medium leading-none">{val(v as number | null)}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {label} {confirmed ? "(confirmed)" : "(you entered)"}
              </p>
            </div>
          ))}
        </div>
        {!confirmed && (
          <Button asChild variant="outline" size="sm">
            <Link href={editStep(1)}>Correct my numbers</Link>
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
