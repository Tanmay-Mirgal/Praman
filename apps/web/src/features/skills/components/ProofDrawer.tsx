"use client";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { SlideOverDrawer } from "@/components/shared/SlideOverDrawer";
import { TIER_HELP, type TieredSkill } from "../schemas/types";
import { RequestSignoffButton } from "@/features/signoff/components/RequestSignoffButton";
import { SkillTimeline } from "./SkillTimeline";
import { TierBadge } from "./TierBadge";

const SOURCE: Record<string, string> = {
  skill_test: "Skill test",
  bundle_assessment: "Stack assessment",
  drive_qualifier: "Drive qualifier",
  mock_assessment: "Mock interview practice",
  officer_confirmation: "Placement officer",
  github_project: "GitHub project",
};
const fmt = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString(undefined, {
        year: "numeric",
        month: "short",
        day: "numeric",
      })
    : null;

/** The audit trail of one skill: every piece of evidence behind its tier, newest first. */
export function ProofDrawer({
  skill,
  onClose,
  onVerify,
}: {
  skill: TieredSkill | null;
  onClose: () => void;
  onVerify: (skill: string) => void;
}) {
  return (
    <SlideOverDrawer
      open={skill !== null}
      onOpenChange={(o) => !o && onClose()}
      title={skill ? skill.name : "Skill proof"}
      subtitle="Audit trail, newest evidence first"
      badge={skill ? <TierBadge tier={skill.tier} state={skill.proof?.state} /> : undefined}
    >
      {skill && (
        <>
          <p className="mt-4 rounded-lg bg-secondary p-2.5 text-sm">
            {skill.proof?.state === "expired"
              ? `Your proof for this skill expired on ${fmt(skill.proof.expiresAt)}. Proofs last a year; pass a test again to restore it.`
              : TIER_HELP[skill.tier]}
            {skill.proof?.state === "expiring" && (
              <span className="mt-1 block text-muted-foreground">
                This proof expires on {fmt(skill.proof.expiresAt)}. Retake a test before then to
                keep it.
              </span>
            )}
            {skill.proof?.state === "current" && (
              <span className="mt-1 block text-muted-foreground">
                Valid until {fmt(skill.proof.expiresAt)}.
              </span>
            )}
          </p>
          <h4 className="mt-5 text-sm font-semibold">Evidence</h4>
          {skill.evidences.length ? (
            <ol className="mt-2 space-y-2 text-sm">
              {skill.evidences.map((e) => (
                <li key={`${e.source}:${e.refId}`} className="rounded-lg border p-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">
                      {SOURCE[e.source] ?? e.source}
                      {e.expired && (
                        <span className="ml-2 text-xs font-normal text-destructive">expired</span>
                      )}
                    </span>
                    <span className="metric text-xs text-muted-foreground">
                      {[fmt(e.verifiedAt), e.score !== null ? `${e.score}%` : null]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </div>
                  <p className="mt-1 text-muted-foreground">{e.label}</p>
                </li>
              ))}
            </ol>
          ) : (
            <p className="mt-2 text-sm text-muted-foreground">
              Nothing verifies this yet. That is where every skill starts.
            </p>
          )}
          <SkillTimeline skill={skill.name} />
          {skill.support.length > 0 && (
            <>
              <h4 className="mt-5 text-sm font-semibold">On your profile</h4>
              <ul className="mt-2 space-y-1.5 text-sm text-muted-foreground">
                {skill.support.map((x, i) => (
                  <li key={i}>{x.label}</li>
                ))}
              </ul>
            </>
          )}
          {(skill.tier !== "verified" ||
            skill.proof?.state === "expiring" ||
            skill.proof?.state === "expired") && (
            <div className="mt-4">
              <RequestSignoffButton skill={skill.name} />
            </div>
          )}
          {(skill.tier !== "verified" || skill.proof?.state === "expiring") && (
            <div className="mt-6 space-y-2 rounded-lg bg-secondary p-3 text-sm">
              <p className="font-medium">
                {skill.proof?.state === "expired" || skill.proof?.state === "expiring"
                  ? `Refresh ${skill.name}`
                  : `Verify ${skill.name}`}
              </p>
              <p className="text-muted-foreground">
                Take the stack assessment that includes it, or the single-skill test (10 questions,
                80% to pass).
              </p>
              <div className="flex flex-wrap gap-2">
                <Button onClick={() => onVerify(skill.name)}>Find its stack assessment</Button>
                <Button asChild variant="outline">
                  <Link href={`/student/skills?skill=${encodeURIComponent(skill.name)}`}>
                    Single-skill test
                  </Link>
                </Button>
              </div>
            </div>
          )}
        </>
      )}
    </SlideOverDrawer>
  );
}
