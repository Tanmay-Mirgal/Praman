"use client";
import Link from "next/link";
import type { SkillView } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, SheetContent } from "@/components/ui/dialog";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { editStep } from "@/features/profile/hooks";

const WHY = {
  verified: "Verified: you passed this skill's test (80%+), a scored assessment met the rubric, or an officer confirmed it.",
  evidence_linked: "In progress: a project or achievement supports this skill, but it has not passed a skill test or been confirmed by an officer yet.",
  self_declared: "Unverified: you listed this skill and nothing on your profile proves it yet.",
} as const;

/** Slide-over with the proof behind one skill. The matrix stays a summary; detail lives here. */
export function SkillProofSheet({ skill, onClose }: { skill: SkillView | null; onClose: () => void }) {
  return (
    <Dialog open={skill !== null} onOpenChange={(o) => !o && onClose()}>
      <SheetContent title={skill ? `${skill.name} proof` : "Skill proof"}>
        {skill && (
          <>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-xl font-semibold">{skill.name}</h3>
                <div className="mt-2">
                  <StatusBadge status={skill.status} />
                </div>
              </div>
              <DialogClose render={<Button variant="ghost" size="sm" />}>Close</DialogClose>
            </div>
            <h4 className="mt-6 text-sm font-semibold">Why this status</h4>
            <p className="mt-1 rounded-lg bg-secondary p-2.5 text-sm">{WHY[skill.status]}</p>
            <h4 className="mt-4 text-sm font-semibold">Proof on your profile</h4>
            {skill.support.length ? (
              <ul className="mt-2 space-y-2 text-sm">
                {skill.support.map((x, i) => (
                  <li key={i} className="rounded-lg border p-2.5">
                    <Badge>{x.type}</Badge> <span className="ml-1">{x.label}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-muted-foreground">Nothing supports this yet. A claim without proof is never shown as verified.</p>
            )}
            {skill.status !== "verified" && (
              <div className="mt-6 space-y-2 rounded-lg bg-secondary p-3 text-sm">
                <p className="font-medium">Verify {skill.name}</p>
                <p className="text-muted-foreground">Take the {skill.name} skill test (10 questions) and score 80% or more. You also get a badge. No project is needed.</p>
                <div className="flex flex-wrap gap-2">
                  <Button asChild>
                    <Link href={`/student/skills?skill=${encodeURIComponent(skill.name)}`}>Take the {skill.name} test</Link>
                  </Button>
                  <Button asChild variant="outline">
                    <Link href={editStep(4)}>Add a project</Link>
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </SheetContent>
    </Dialog>
  );
}
