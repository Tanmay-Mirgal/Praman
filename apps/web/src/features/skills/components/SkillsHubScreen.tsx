"use client";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Loading } from "@/components/shared/Loader";
import { PageHeader } from "@/components/shared/PageHeader";
import { useAssessmentRun } from "../hooks/useAssessmentRun";
import { useSkillsHub } from "../hooks/useSkillsHub";
import { normSkillName, type Bundle, type TieredSkill } from "../schemas/types";
import { AssessmentResultView } from "./AssessmentResultView";
import { AssessmentRunner, enterFullscreen } from "./AssessmentRunner";
import { BundleCard } from "./BundleCard";
import { ProofDrawer } from "./ProofDrawer";
import { RefreshPanel } from "./RefreshPanel";
import { RoleReadinessHeader } from "./RoleReadinessHeader";
import { SkillInventory } from "./SkillInventory";
import { SkillTestsScreen } from "./SkillTestsScreen";

/** Skills hub: role readiness, stack assessments, and every skill with its proof. `?skill=` keeps the single-skill test. */
export function SkillsHubScreen() {
  const [single, setSingle] = useState<boolean | null>(null);
  useEffect(() => setSingle(new URLSearchParams(window.location.search).has("skill")), []);
  if (single === null) return <Loading />;
  return single ? <SkillTestsScreen /> : <Hub />;
}

function Hub() {
  const hub = useSkillsHub();
  const { run, prepare, start, finish, ended, fail, reset } = useAssessmentRun();
  const [open, setOpen] = useState<TieredSkill | null>(null);
  const [fsRefused, setFsRefused] = useState(false);

  if (hub.isLoading) return <Loading />;
  const next = hub.bundles.find((b) => b.id === hub.nextBundleId) ?? null;
  const busy = run.phase === "preparing";
  const startBundle = (b: Bundle) => void prepare({ kind: "bundle", bundleId: b.id });
  const bundleFor = (skill: string) => hub.bundles.find((b) => b.unlocks > 0 && b.skills.some((s) => normSkillName(s.name) === normSkillName(skill)));

  if (run.phase === "running") return <AssessmentRunner t={run.started} onResult={finish} onEnded={ended} onError={fail} />;

  return (
    <div className="space-y-6">
      <PageHeader title="Skills" hint="Verify your skills with short stack assessments. Every skill shows the proof behind it." />
      {hub.profile && <RoleReadinessHeader role={hub.profile.user.targetRole} readiness={hub.profile.readiness} nextBundleTitle={next?.title ?? null} onVerifyNext={() => next && startBundle(next)} />}

      <RefreshPanel
        items={hub.refreshItems}
        onBundle={(id) => { const b = hub.bundles.find((x) => x.id === id); if (b) startBundle(b); }}
        onSkillTest={(skill) => { window.location.href = `/student/skills?skill=${encodeURIComponent(skill)}`; }}
      />

      {run.phase === "preparing" && (
        <Card><CardContent className="py-5" role="status" aria-live="polite">Writing and checking your questions. This takes about 20 to 40 seconds.</CardContent></Card>
      )}
      {run.phase === "ready" && (
        <Card>
          <CardContent className="flex flex-wrap items-center justify-between gap-3 py-5">
            <div>
              <h2 className="font-semibold">Your assessment is ready</h2>
              <p className="text-sm text-muted-foreground">{run.paper.questions} questions on {run.paper.skills.join(", ")}, {run.paper.minutes} minutes. It runs in full screen; leaving it ends the test.</p>
              {fsRefused && <p className="mt-1 text-sm text-destructive">Your browser did not allow full screen. Allow it and try again.</p>}
            </div>
            <div className="flex gap-2">
              <Button variant="outline" onClick={reset}>Not now</Button>
              <Button onClick={async () => { setFsRefused(false); if (await enterFullscreen()) void start(run.paper.id); else setFsRefused(true); }}>Start now</Button>
            </div>
          </CardContent>
        </Card>
      )}
      {run.phase === "result" && <AssessmentResultView r={run.result} onClose={reset} />}
      {run.phase === "ended" && (
        <Card><CardContent className="flex flex-wrap items-center justify-between gap-3 py-5"><p>The test ended because you left full screen or switched tab. Nothing was verified; you can start a new one.</p><Button onClick={reset}>OK</Button></CardContent></Card>
      )}
      {run.phase === "error" && (
        <Card><CardContent className="flex flex-wrap items-center justify-between gap-3 py-5"><p role="alert">{run.message}</p><Button onClick={reset}>OK</Button></CardContent></Card>
      )}

      <section aria-labelledby="bundles-h" className="space-y-3">
        <h2 id="bundles-h" className="text-lg font-semibold tracking-tight">Stack assessments</h2>
        {hub.bundles.length ? (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {hub.bundles.map((b) => <BundleCard key={b.id} bundle={b} highlighted={b.id === hub.nextBundleId} busy={busy} onStart={() => startBundle(b)} />)}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">Set a target role on your profile to see the stack assessments that fit it.</p>
        )}
      </section>

      <section aria-labelledby="inv-h" className="space-y-3">
        <h2 id="inv-h" className="text-lg font-semibold tracking-tight">Your skills</h2>
        <SkillInventory skills={hub.skills} onOpen={setOpen} />
      </section>

      <ProofDrawer
        skill={open}
        onClose={() => setOpen(null)}
        onVerify={(name) => {
          const b = bundleFor(name);
          setOpen(null);
          if (b) startBundle(b);
        }}
      />
    </div>
  );
}
