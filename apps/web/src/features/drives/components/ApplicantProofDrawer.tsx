"use client";
import { SlideOverDrawer } from "@/components/shared/SlideOverDrawer";
import { Loading } from "@/components/shared/Loader";
import { TierBadge } from "@/features/skills/components/TierBadge";
import { useProof } from "../hooks/useShortlist";
import type { ProofEvidence } from "../schemas/types";

function Skills({
  title,
  items,
  tier,
}: {
  title: string;
  items: ProofEvidence[];
  tier: "verified" | "project_backed";
}) {
  if (!items.length) return null;
  return (
    <section className="mt-5">
      <h4 className="text-sm font-semibold">{title}</h4>
      <ul className="mt-2 space-y-2 text-sm">
        {items.map((s) => (
          <li key={s.name} className="rounded-lg border p-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium">{s.name}</span>
              <TierBadge tier={tier} />
            </div>
            <ul className="mt-1 space-y-0.5 text-muted-foreground">
              {s.evidences.map((e) => (
                <li key={`${e.source}:${e.refId}`}>
                  {e.label}
                  {e.score !== null ? ` (${e.score}%)` : ""}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Instant proof for one applicant: verified skills with their evidence, academics, and the mock interview only if the student shared it. */
export function ApplicantProofDrawer({
  driveId,
  appId,
  onClose,
}: {
  driveId: string;
  appId: string | null;
  onClose: () => void;
}) {
  const q = useProof(driveId, appId);
  const p = q.data;
  return (
    <SlideOverDrawer
      open={appId !== null}
      onOpenChange={(o) => !o && onClose()}
      title={p ? p.student.name : "Applicant proof"}
      subtitle={
        p
          ? [p.student.branch, p.student.gradYear, p.student.targetRole].filter(Boolean).join(" · ")
          : undefined
      }
    >
      {!p ? (
        <Loading />
      ) : (
        <>
          <p className="mt-3 rounded-lg bg-secondary p-2.5 text-sm">
            {Math.round(p.match.score)}% match for this drive.{" "}
            {p.match.missingMustHaves.length
              ? `Missing: ${p.match.missingMustHaves.join(", ")}.`
              : "No must-have skill is missing."}
          </p>
          <section className="mt-4 text-sm">
            <h4 className="font-semibold">Academics</h4>
            {p.academics.confirmed ? (
              <p>
                Confirmed: CGPA {p.academics.confirmed.cgpa ?? "-"},{" "}
                {p.academics.confirmed.backlogs ?? "-"} backlog(s).
              </p>
            ) : (
              <p className="text-muted-foreground">
                Not confirmed yet. The student entered CGPA {p.academics.entered.cgpa ?? "-"} and{" "}
                {p.academics.entered.backlogs ?? "-"} backlog(s).
              </p>
            )}
          </section>
          <Skills title="Verified skills" items={p.verified} tier="verified" />
          <Skills title="Project-backed skills" items={p.projectBacked} tier="project_backed" />
          <p className="mt-4 text-sm text-muted-foreground">
            {p.claimedCount} more skill{p.claimedCount === 1 ? "" : "s"} claimed on the profile
            without proof.
          </p>
          <section className="mt-5 text-sm">
            <h4 className="font-semibold">Mock interview</h4>
            {p.mock.shared ? (
              p.mock.overall !== null ? (
                <p>
                  Overall {Math.round(p.mock.overall)}%
                  {p.mock.rounds
                    ? ` (aptitude ${p.mock.rounds.aptitude ?? "-"}, coding ${p.mock.rounds.coding ?? "-"}, interview ${p.mock.rounds.interview ?? "-"})`
                    : ""}
                  . Practice only; it never decides eligibility.
                </p>
              ) : (
                <p className="text-muted-foreground">
                  Shared, but no completed mock interview yet.
                </p>
              )
            ) : (
              <p className="text-muted-foreground">Not shared by the student.</p>
            )}
          </section>
        </>
      )}
    </SlideOverDrawer>
  );
}
