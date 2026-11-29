"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/shared/EmptyState";
import { Loading } from "@/components/shared/Loader";
import { PageHeader } from "@/components/shared/PageHeader";
import { useQueryClient } from "@tanstack/react-query";
import { useStudentDrives } from "../hooks/useStudentDrives";
import type { DriveTabId, StudentDriveRow } from "../schemas/types";
import { DriveCard } from "./DriveCard";
import { DriveFilters } from "./DriveFilters";
import { AppealDialog } from "@/features/appeals/components/AppealDialog";
import { QualifierDialog } from "./QualifierDialog";

const TABS: Array<[DriveTabId, string, string]> = [
  ["ready", "Ready to apply", "No drives are ready for you yet. Verify skills on the Skills page, or check Almost eligible."],
  ["almost", "Almost eligible", "Nothing is one short test away right now."],
  ["all", "All drives", "No upcoming drives match. Your Placement Officer publishes them here."],
];

export function StudentDrivesScreen() {
  const d = useStudentDrives();
  const qc = useQueryClient();
  const [qualify, setQualify] = useState<StudentDriveRow | null>(null);
  const [appeal, setAppeal] = useState<StudentDriveRow | null>(null);
  return (
    <div className="space-y-5">
      <PageHeader title="Placement drives" hint="Drives sorted by how ready you are. Practice results never decide eligibility." />
      <div role="tablist" aria-label="Drives" className="flex flex-wrap gap-1">
        {TABS.map(([id, label]) => (
          <Button key={id} role="tab" aria-selected={d.tab === id} variant={d.tab === id ? "secondary" : "ghost"} onClick={() => d.setTab(id)} className={d.tab === id ? "font-semibold" : ""}>
            {label} <span className="metric ml-1 text-muted-foreground">{d.byTab[id].length}</span>
          </Button>
        ))}
      </div>
      {d.tab === "all" && <DriveFilters value={d.filters} onChange={d.setFilters} />}
      {d.isLoading && <Loading />}
      {!d.isLoading && d.byTab[d.tab].length === 0 && <EmptyState title={TABS.find((t) => t[0] === d.tab)![2]} action={d.tab !== "all" ? { label: "Open Skills", href: "/student/skills" } : undefined} />}
      <div className="space-y-3">
        {d.byTab[d.tab].map((row) => (
          <DriveCard key={row.id} d={row} applying={d.applying === row.id} onApply={() => d.apply(row.id)} onQualify={() => setQualify(row)} onAppeal={() => setAppeal(row)} />
        ))}
      </div>
      <AppealDialog driveId={appeal?.id ?? ""} company={appeal?.company ?? ""} rules={appeal ? appeal.appealable : null} onClose={() => setAppeal(null)} />
      <QualifierDialog drive={qualify} onClose={() => setQualify(null)} onUnlocked={() => void qc.invalidateQueries({ queryKey: ["student-drives"] })} />
    </div>
  );
}
